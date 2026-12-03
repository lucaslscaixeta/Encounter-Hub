import hashlib
import os
import secrets

from datetime import datetime, timedelta, timezone
from functools import wraps
from urllib.parse import urlencode
from flask import Blueprint, g, jsonify, redirect, request
from psycopg.errors import UniqueViolation
from werkzeug.security import check_password_hash, generate_password_hash
from banco import get_connection
from servico_email import enviar_email
from imagens import (
    save_uploaded_image,
    delete_image_file,
    public_url,
    StorageError,
)
import limites


auth_bp = Blueprint("auth", __name__)

TOKEN_DURATION = timedelta(days=7)

# Endereços usados nos links enviados por e-mail. Em produção, configure
# BACKEND_URL e FRONTEND_URL no .env com os endereços públicos.
BACKEND_URL = (os.getenv("BACKEND_URL") or "http://localhost:5000").rstrip("/")
FRONTEND_URL = (os.getenv("FRONTEND_URL") or "http://localhost:5173").rstrip("/")


def hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_auth_token(user_id):
    token = secrets.token_urlsafe(32)
    expires_at = (datetime.now(timezone.utc) + TOKEN_DURATION).isoformat()

    with get_connection() as connection:
        connection.execute(
            """
            INSERT INTO auth_tokens (user_id, token_hash, expires_at)
            VALUES (%s, %s, %s)
            """,
            (user_id, hash_token(token), expires_at)
        )

    return token


def get_user_by_token(token):
    if not isinstance(token, str) or not token:
        return None

    with get_connection() as connection:
        row = connection.execute(
            """
            SELECT users.id, users.name, users.email,
                   users.avatar_filename,
                   auth_tokens.expires_at
            FROM auth_tokens
            JOIN users ON users.id = auth_tokens.user_id
            WHERE auth_tokens.token_hash = %s
            """,
            (hash_token(token),)
        ).fetchone()

    if row is None:
        return None

    if datetime.now(timezone.utc) >= datetime.fromisoformat(row["expires_at"]):
        return None

    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "avatar_url": public_url("avatars", row["avatar_filename"]),
    }


def get_request_token():
    header = request.headers.get("Authorization", "")

    if header.startswith("Bearer "):
        return header[len("Bearer "):].strip()

    return ""


def login_required(view):
    # Exige o cabeçalho "Authorization: Bearer <token>" e preenche g.user.
    @wraps(view)
    def wrapper(*args, **kwargs):
        user = get_user_by_token(get_request_token())

        if user is None:
            return jsonify({
                "error": "Sua sessão expirou. Entre novamente."
            }), 401

        g.user = user
        return view(*args, **kwargs)

    return wrapper


@auth_bp.route("/api/register", methods=["POST"])
def register():
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({"error": "Envie os dados em formato JSON."}), 400

    name = data.get("name", "")
    email = data.get("email", "")
    password = data.get("password", "")

    if not all(isinstance(value, str) for value in (name, email, password)):
        return jsonify({"error": "Os dados enviados são inválidos."}), 400

    name = name.strip()
    email = email.strip().lower()

    if not name or not email or not password:
        return jsonify({"error": "Preencha todos os campos."}), 400

    if len(name) > 20:
        return jsonify({"error": "O nome deve ter até 20 caracteres."}), 400

    if len(email) > 254 or "@" not in email:
        return jsonify({"error": "Informe um e-mail válido."}), 400

    if len(password) < 8:
        return jsonify({
            "error": "A senha deve ter pelo menos 8 caracteres."
        }), 400

    if len(password) > 1024:
        return jsonify({"error": "A senha é muito longa."}), 400

    # LGPD: o cadastro só é feito com o aceite da Política de Privacidade.
    if data.get("accept_privacy") is not True:
        return jsonify({
            "error": "Aceite a Política de Privacidade para criar a conta."
        }), 400

    # Cada cadastro envia um e-mail; limita para evitar uso como spam.
    register_key = f"cadastro-ip:{limites.client_ip()}"
    blocked = limites.check_limits((register_key, limites.REGISTER_PER_IP))

    if blocked:
        return blocked

    limites.record(register_key)

    password_hash = generate_password_hash(password)

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    expires_at = (
        datetime.now(timezone.utc) + timedelta(hours=24)
    ).isoformat()

    try:
        with get_connection() as connection:
            cursor = connection.execute(
                """
                INSERT INTO users (
                    name,
                    email,
                    password_hash,
                    email_verified,
                    verification_token_hash,
                    verification_expires_at,
                    privacy_accepted_at
                )
                VALUES (%s, %s, %s, 0, %s, %s, now())
                RETURNING id
                """,
                (name, email, password_hash, token_hash, expires_at)
            )
            user_id = cursor.fetchone()["id"]

    except UniqueViolation:
        return jsonify({
            "error": "Este e-mail já está cadastrado."
        }), 409

    verification_url = (
        f"{BACKEND_URL}/api/verify-email?"
        f"{urlencode({'token': token})}"
    )

    conteudo = (
        f"Olá, {name}!\n\n"
        "Obrigado por se cadastrar no Encounter Hub.\n"
        "Para confirmar seu endereço de e-mail, acesse:\n\n"
        f"{verification_url}\n\n"
        "Este link expira em 24 horas.\n"
        "Se você não criou esta conta, ignore esta mensagem."
    )

    try:
        enviado = enviar_email(
            email,
            "Confirme seu e-mail - Encounter Hub",
            conteudo
        )
    except (ValueError, OSError):
        enviado = False

    if not enviado:
        with get_connection() as connection:
            connection.execute(
                """
                DELETE FROM users
                WHERE id = %s AND email_verified = 0
                """,
                (user_id,)
            )

        return jsonify({
            "error": (
                "Não foi possível enviar o e-mail de confirmação. "
                "Tente novamente mais tarde."
            )
        }), 503

    return jsonify({
        "message": (
            "Cadastro realizado! Verifique seu e-mail "
            "para ativar sua conta."
        )
    }), 201


def verification_response(result, status_code, payload):
    """Responde à confirmação de e-mail.

    Quem abre o link do e-mail no navegador é levado para a tela de
    confirmação do site (?email_verificado=<result>); as demais chamadas
    recebem JSON.
    """
    if "text/html" in request.headers.get("Accept", ""):
        query = urlencode({"email_verificado": result})
        return redirect(f"{FRONTEND_URL}/?{query}", code=302)

    return jsonify(payload), status_code


@auth_bp.route("/api/verify-email", methods=["GET"])
def verify_email():
    token = request.args.get("token", "").strip()

    if not token:
        return verification_response("invalido", 400, {
            "error": "Token de confirmação não informado."
        })

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    with get_connection() as connection:
        user = connection.execute(
            """
            SELECT id, email_verified, verification_expires_at
            FROM users
            WHERE verification_token_hash = %s
            """,
            (token_hash,)
        ).fetchone()

        if user is None:
            return verification_response("invalido", 400, {
                "error": "Link de confirmação inválido ou já utilizado."
            })

        if user["email_verified"]:
            return verification_response("ja-confirmado", 200, {
                "message": "Este e-mail já foi confirmado."
            })

        expires_at = datetime.fromisoformat(
            user["verification_expires_at"]
        )

        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)

        if datetime.now(timezone.utc) >= expires_at:
            return verification_response("expirado", 400, {
                "error": "Este link expirou. Solicite um novo."
            })

        connection.execute(
            """
            UPDATE users
            SET email_verified = 1,
                verification_token_hash = NULL,
                verification_expires_at = NULL
            WHERE id = %s
            """,
            (user["id"],)
        )

    return verification_response("confirmado", 200, {
        "message": "E-mail confirmado com sucesso! Sua conta está ativada."
    })


@auth_bp.route("/api/login", methods=["POST"])
def login():
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "error": "Envie os dados em formato JSON."
        }), 400

    email = data.get("email", "")
    password = data.get("password", "")

    if not isinstance(email, str) or not isinstance(password, str):
        return jsonify({
            "error": "Os dados enviados são inválidos."
        }), 400

    email = email.strip().lower()

    if not email or not password:
        return jsonify({
            "error": "Preencha o e-mail e a senha."
        }), 400

    # Só tentativas erradas contam. A chave da conta inclui o IP para que
    # alguém de fora não consiga bloquear o login do dono da conta.
    ip = limites.client_ip()
    account_key = f"login-conta:{email}|{ip}"
    ip_key = f"login-ip:{ip}"

    blocked = limites.check_limits(
        (account_key, limites.LOGIN_FAILURES_PER_ACCOUNT),
        (ip_key, limites.LOGIN_FAILURES_PER_IP),
    )

    if blocked:
        return blocked

    with get_connection() as connection:
        user = connection.execute(
            """
            SELECT id, name, email, password_hash,
                   email_verified, avatar_filename
            FROM users
            WHERE email = %s
            """,
            (email,)
        ).fetchone()

    if user is None or not check_password_hash(
        user["password_hash"], password
    ):
        limites.record(account_key, ip_key)

        return jsonify({
            "error": "E-mail ou senha incorretos."
        }), 401

    limites.clear(account_key)

    if not user["email_verified"]:
        return jsonify({
            "error": "Confirme seu e-mail antes de entrar."
        }), 403

    token = create_auth_token(user["id"])

    return jsonify({
        "message": "Login realizado com sucesso!",
        "token": token,
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
            "avatar_url": public_url("avatars", user["avatar_filename"]),
        }
    }), 200


@auth_bp.route("/api/logout", methods=["POST"])
@login_required
def logout():
    token_hash = hash_token(get_request_token())

    with get_connection() as connection:
        connection.execute(
            "DELETE FROM auth_tokens WHERE token_hash = %s",
            (token_hash,)
        )

    return jsonify({"message": "Você saiu da sua conta."}), 200


@auth_bp.route("/api/me", methods=["GET"])
@login_required
def me():
    return jsonify({"user": g.user}), 200


@auth_bp.route("/api/me", methods=["PATCH"])
@login_required
def update_profile():
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "error": "Envie os dados em formato JSON."
        }), 400

    name = data.get("name", "").strip()

    if not name:
        return jsonify({
            "error": "O nome não pode ficar vazio."
        }), 400

    if len(name) > 20:
        return jsonify({
            "error": "O nome deve ter no máximo 20 caracteres."
        }), 400

    with get_connection() as connection:
        connection.execute(
            "UPDATE users SET name = %s WHERE id = %s",
            (name, g.user["id"])
        )

    return jsonify({
        "message": "Perfil atualizado com sucesso!",
        "user": {
            **g.user,
            "name": name
        }
    }), 200


@auth_bp.route("/api/me/avatar", methods=["POST"])
@login_required
def update_profile_avatar():
    image = request.files.get("avatar")

    try:
        new_filename = save_uploaded_image(
            image,
            "avatars",
            5 * 1024 * 1024
        )
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    except StorageError as error:
        return jsonify({"error": str(error)}), 502

    old_filename = None

    try:
        with get_connection() as connection:
            user = connection.execute(
                "SELECT avatar_filename FROM users WHERE id = %s",
                (g.user["id"],)
            ).fetchone()

            old_filename = user["avatar_filename"]

            connection.execute(
                "UPDATE users SET avatar_filename = %s WHERE id = %s",
                (new_filename, g.user["id"])
            )

    except Exception:
        delete_image_file("avatars", new_filename)
        raise

    if old_filename:
        delete_image_file("avatars", old_filename)

    avatar_url = public_url("avatars", new_filename)

    return jsonify({
        "message": "Foto de perfil atualizada com sucesso!",
        "user": {
            **g.user,
            "avatar_url": avatar_url
        }
    }), 200


@auth_bp.route("/api/forgot-password", methods=["POST"])
def forgot_password():
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "error": "Envie os dados em formato JSON."
        }), 400

    email = data.get("email", "")

    if not isinstance(email, str):
        return jsonify({
            "error": "Informe um e-mail válido."
        }), 400

    email = email.strip().lower()

    if not email or len(email) > 254 or "@" not in email:
        return jsonify({
            "error": "Informe um e-mail válido."
        }), 400

    ip_key = f"recuperacao-ip:{limites.client_ip()}"
    account_key = f"recuperacao-conta:{email}"
    blocked = limites.check_limits(
        (ip_key, limites.FORGOT_PASSWORD_PER_IP),
        (account_key, limites.FORGOT_PASSWORD_PER_ACCOUNT),
    )

    if blocked:
        return blocked

    limites.record(ip_key, account_key)

    # A resposta é a mesma, exista ou não uma conta com esse e-mail.
    mensagem = (
        "Se houver uma conta cadastrada com esse e-mail, "
        "você receberá as instruções para redefinir sua senha."
    )

    with get_connection() as connection:
        user = connection.execute(
            """
            SELECT id, name, email
            FROM users
            WHERE email = %s
            """,
            (email,)
        ).fetchone()

        if user is None:
            return jsonify({"message": mensagem}), 200

        token = secrets.token_urlsafe(32)
        token_hash = hash_token(token)
        expires_at = datetime.now(timezone.utc) + timedelta(hours=1)

        # Invalida solicitações anteriores do mesmo usuário.
        connection.execute(
            "DELETE FROM password_reset_tokens WHERE user_id = %s",
            (user["id"],)
        )

        connection.execute(
            """
            INSERT INTO password_reset_tokens (
                user_id, token_hash, expires_at
            )
            VALUES (%s, %s, %s)
            """,
            (user["id"], token_hash, expires_at)
        )

    reset_url = f"{FRONTEND_URL}/?{urlencode({'reset_token': token})}"

    conteudo = (
        f"Olá, {user['name']}!\n\n"
        "Recebemos uma solicitação para redefinir sua senha "
        "no Encounter Hub.\n\n"
        "Para cadastrar uma nova senha, acesse o link:\n\n"
        f"{reset_url}\n\n"
        "Este link expira em 1 hora e pode ser utilizado apenas uma vez.\n"
        "Se você não solicitou a recuperação, ignore este e-mail."
    )

    try:
        enviado = enviar_email(
            user["email"],
            "Recuperação de senha - Encounter Hub",
            conteudo
        )
    except (ValueError, OSError):
        enviado = False

    if not enviado:
        with get_connection() as connection:
            connection.execute(
                """
                DELETE FROM password_reset_tokens
                WHERE user_id = %s AND token_hash = %s
                """,
                (user["id"], token_hash)
            )

    return jsonify({"message": mensagem}), 200


@auth_bp.route("/api/reset-password", methods=["POST"])
def reset_password():
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "error": "Envie os dados em formato JSON."
        }), 400

    token = data.get("token", "")
    password = data.get("password", "")

    if not isinstance(token, str) or not isinstance(password, str):
        return jsonify({
            "error": "Os dados enviados são inválidos."
        }), 400

    token = token.strip()

    # Evita tentativas em massa de adivinhar links de recuperação.
    reset_key = f"redefinicao-ip:{limites.client_ip()}"
    blocked = limites.check_limits((reset_key, limites.RESET_PASSWORD_PER_IP))

    if blocked:
        return blocked

    limites.record(reset_key)

    if not token:
        return jsonify({
            "error": "Link de recuperação inválido ou expirado."
        }), 400

    if len(password) < 8:
        return jsonify({
            "error": "A senha deve ter pelo menos 8 caracteres."
        }), 400

    if len(password) > 1024:
        return jsonify({
            "error": "A senha é muito longa."
        }), 400

    token_hash = hash_token(token)

    with get_connection() as connection:
        reset = connection.execute(
            """
            SELECT user_id, expires_at
            FROM password_reset_tokens
            WHERE token_hash = %s
            """,
            (token_hash,)
        ).fetchone()

        if reset is None:
            return jsonify({
                "error": "Link de recuperação inválido ou expirado."
            }), 400

        expires_at = reset["expires_at"]

        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)

        if datetime.now(timezone.utc) >= expires_at:
            connection.execute(
                """
                DELETE FROM password_reset_tokens
                WHERE token_hash = %s
                """,
                (token_hash,)
            )

            return jsonify({
                "error": "Link de recuperação inválido ou expirado."
            }), 400

        password_hash = generate_password_hash(password)

        connection.execute(
            """
            UPDATE users
            SET password_hash = %s
            WHERE id = %s
            """,
            (password_hash, reset["user_id"])
        )

        # O link só pode ser utilizado uma vez.
        connection.execute(
            """
            DELETE FROM password_reset_tokens
            WHERE user_id = %s
            """,
            (reset["user_id"],)
        )

        # Encerra sessões antigas após a troca de senha.
        connection.execute(
            """
            DELETE FROM auth_tokens
            WHERE user_id = %s
            """,
            (reset["user_id"],)
        )

    return jsonify({
        "message": "Senha redefinida com sucesso! Você já pode entrar."
    }), 200