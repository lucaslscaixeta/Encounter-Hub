import React from "react";
import profileIcon from "./assets/profile-icon.png";
import { apiRequest, getToken, onUnauthorized, setToken } from "./api.js";
import CampaignDetailPage from "./pages/CampaignDetailPage.jsx";
import CampaignsPage from "./pages/CampaignsPage.jsx";
import GameTablePage from "./pages/GameTablePage.jsx";
import SessionsPage from "./pages/SessionsPage.jsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import CharactersPage from "./pages/CharactersPage.jsx";
import { PrivacyPolicyModal, SiteFooter } from "./components/PrivacyPolicy.jsx";
import "./App.css";

function Dashboard({ user, onUserUpdate, onLogout, onAccountDeleted, onOpenPrivacy }) {
  const [activePage, setActivePage] = React.useState("campaigns");
  const [openCampaignId, setOpenCampaignId] = React.useState(null);
  const [tableCampaignId, setTableCampaignId] = React.useState(null);

  function goToPage(page) {
    setOpenCampaignId(null);
    setActivePage(page);
  }

  if (tableCampaignId !== null) {
    return (
      <GameTablePage
        campaignId={tableCampaignId}
        currentUser={user}
        onBack={() => setTableCampaignId(null)}
      />
    );
  }

  return (
    <main className={`campaigns-page ${activePage === "profile" ? "profile-active" : ""}`}>
      <header className="topbar">
        <div className="brand">
          <img
            src="/src/assets/encounter-logo.png"
            alt="Logo Encounter Hub"
          />

          <span>
            Encounter
            <br />
            Hub
          </span>
        </div>

        <nav className="topbar-nav">
          <button
            className="topbar-logout"
            type="button"
            onClick={onLogout}
          >
            Sair
          </button>

          <button
             className="profile-button"
             type="button"
             aria-label="Perfil do usuário"
             onClick={() => goToPage("profile")}
          >
             <img src={user?.avatar_url || profileIcon} alt="" />
          </button>

          <button
            className={`topbar-link ${
              activePage === "campaigns" ? "active" : ""
            }`}
            type="button"
            onClick={() => goToPage("campaigns")}
          >
            Campanhas
          </button>

          <button
            className={`topbar-link ${
              activePage === "sessions" ? "active" : ""
            }`}
            type="button"
            onClick={() => goToPage("sessions")}
          >
            Sessões
          </button>

          <button
            className={`topbar-link ${
              activePage === "characters" ? "active" : ""
            }`}
            type="button"
            onClick={() => goToPage("characters")}
          >
            Suas Fichas
          </button>
        </nav>
      </header>

      {activePage === "campaigns" && openCampaignId === null && (
        <CampaignsPage
          onOpenCampaign={setOpenCampaignId}
          onOpenTable={setTableCampaignId}
        />
      )}

      {activePage === "campaigns" && openCampaignId !== null && (
        <CampaignDetailPage
          campaignId={openCampaignId}
          currentUser={user}
          onBack={() => setOpenCampaignId(null)}
          onOpenTable={setTableCampaignId}
        />
      )}

      {activePage === "sessions" && (
        <SessionsPage
          onGoToCampaigns={() => goToPage("campaigns")}
          onOpenTable={setTableCampaignId}
        />
      )}

      {activePage === "characters" && (
        <CharactersPage onGoToCampaigns={() => goToPage("campaigns")} />
      )}

      {activePage === "profile" && (
        <ProfilePage
          user={user}
          onBack={() => goToPage("campaigns")}
          onUserUpdate={onUserUpdate}
          onAccountDeleted={onAccountDeleted}
          onOpenPrivacy={onOpenPrivacy}
        />
      )}

      <SiteFooter className="campaigns-footer" onOpenPrivacy={onOpenPrivacy} />
    </main>
  );
}

// Mensagens da tela de confirmação, pelo resultado que o backend envia.
const EMAIL_VERIFICATION_RESULTS = {
  confirmado: {
    ok: true,
    title: "E-mail confirmado!",
    text: "Sua conta está ativada. Agora é só entrar com seu e-mail e senha.",
  },
  "ja-confirmado": {
    ok: true,
    title: "E-mail já confirmado",
    text: "Esta conta já estava ativada. Você pode entrar normalmente.",
  },
  expirado: {
    ok: false,
    title: "Link expirado",
    text: "Este link de confirmação venceu (ele vale por 24 horas). Cadastros não confirmados são apagados em até 7 dias; depois disso, você pode se cadastrar de novo com o mesmo e-mail.",
  },
  invalido: {
    ok: false,
    title: "Link inválido",
    text: "Este link não é válido ou já foi usado. Se você já confirmou seu e-mail, é só entrar.",
  },
};


function App() {
  const [user, setUser] = React.useState(null);
  // Enquanto verifica um token salvo, evita mostrar a tela de login.
  const [isRestoring, setIsRestoring] = React.useState(() => Boolean(getToken()));
  const [showRegister, setShowRegister] = React.useState(false);
  const [loginMessage, setLoginMessage] = React.useState("");
  const [isLoggingIn, setIsLoggingIn] = React.useState(false);
  const [registerName, setRegisterName] = React.useState("");
  const [registerEmail, setRegisterEmail] = React.useState("");
  const [registerPassword, setRegisterPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [registerMessage, setRegisterMessage] = React.useState("");
  const [isRegistering, setIsRegistering] = React.useState(false);
  const [showForgotPassword, setShowForgotPassword] = React.useState(false);
  const [forgotEmail, setForgotEmail] = React.useState("");
  const [forgotMessage, setForgotMessage] = React.useState("");
  const [isRequestingReset, setIsRequestingReset] = React.useState(false);
  const [resetToken, setResetToken] = React.useState(() => new URLSearchParams(window.location.search).get("reset_token") || "");
  const [showResetPassword, setShowResetPassword] = React.useState(() => Boolean(new URLSearchParams(window.location.search).get("reset_token")));
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("");
  const [resetMessage, setResetMessage] = React.useState("");
  const [isResettingPassword, setIsResettingPassword] = React.useState(false);
  const [resetCompleted, setResetCompleted] = React.useState(false);
  // Resultado do link de confirmação de e-mail (o backend redireciona para cá).
  const [emailVerification, setEmailVerification] = React.useState(() => new URLSearchParams(window.location.search).get("email_verificado") || "");
  const [acceptPrivacy, setAcceptPrivacy] = React.useState(false);
  const [showPrivacy, setShowPrivacy] = React.useState(false);
  const openPrivacy = React.useCallback(() => setShowPrivacy(true), []);
  const closePrivacy = React.useCallback(() => setShowPrivacy(false), []);
  const privacyModal = showPrivacy && <PrivacyPolicyModal onClose={closePrivacy} />;

  React.useEffect(() => {
    onUnauthorized(() => {
      setToken("");
      setUser(null);
      setLoginMessage("Sua sessão expirou. Entre novamente.");
    });

    if (!getToken()) {
      return;
    }

    apiRequest("/api/me")
      .then((data) => setUser(data.user))
      .catch(() => setToken(""))
      .finally(() => setIsRestoring(false));
  }, []);

  async function handleLogout() {
    try {
      await apiRequest("/api/logout", { method: "POST" });
    } catch {
      // Mesmo sem resposta do servidor, a sessão local é encerrada.
    }

    setToken("");
    setUser(null);
  }

  // A conta já não existe no servidor; só encerra a sessão local.
  function handleAccountDeleted() {
    setToken("");
    setUser(null);
    setLoginMessage("Sua conta foi excluída.");
  }


async function handleSubmit(event) {
  event.preventDefault();
  setLoginMessage("");
  setIsLoggingIn(true);

  const form = event.currentTarget;
  const email = form.elements.email.value;
  const password = form.elements.password.value;

  try {
    const response = await fetch("http://127.0.0.1:5000/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json();

    if (!response.ok) {
      setLoginMessage(data.error || "Não foi possível entrar.");
      return;
    }

    setToken(data.token);
    setUser(data.user);
  } catch {
    setLoginMessage(
      "Não foi possível conectar ao servidor. Verifique se o backend está ativo."
    );
  } finally {
    setIsLoggingIn(false);
  }
}


  function handleForgotPassword() {
  setLoginMessage("");
  setForgotEmail("");
  setForgotMessage("");
  setShowForgotPassword(true);
}

  async function handleRequestReset(event) {
  event.preventDefault();
  setForgotMessage("");
  setIsRequestingReset(true);

  try {
    const response = await fetch(
      "http://127.0.0.1:5000/api/forgot-password",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: forgotEmail }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      setForgotMessage(data.error || "Não foi possível processar a solicitação.");
      return;
    }

    setForgotMessage(data.message);
  } catch {
    setForgotMessage(
      "Não foi possível conectar ao servidor. Verifique se o backend está ativo."
    );
  } finally {
    setIsRequestingReset(false);
  }
}

async function handleResetPassword(event) {
  event.preventDefault();
  setResetMessage("");

  if (newPassword !== confirmNewPassword) {
    setResetMessage("As senhas não coincidem.");
    return;
  }

  setIsResettingPassword(true);

  try {
    const response = await fetch(
      "http://127.0.0.1:5000/api/reset-password",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          token: resetToken,
          password: newPassword,
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      setResetMessage(data.error || "Não foi possível redefinir a senha.");
      return;
    }

    setResetCompleted(true);
    setResetToken("");
    setNewPassword("");
    setConfirmNewPassword("");
    setResetMessage(data.message);

    // Remove o token da barra de endereço após a redefinição.
    window.history.replaceState({}, "", window.location.pathname);
  } catch {
    setResetMessage(
      "Não foi possível conectar ao servidor. Verifique se o backend está ativo."
    );
  } finally {
    setIsResettingPassword(false);
  }
}

function handleBackToLogin() {
  setShowForgotPassword(false);
  setShowResetPassword(false);
  setForgotMessage("");
  setResetMessage("");
  setLoginMessage("");
  setResetCompleted(false);
  setNewPassword("");
  setConfirmNewPassword("");
  setForgotEmail("");
  setEmailVerification("");

  window.history.replaceState({}, "", window.location.pathname);
}

  async function handleCreateAccount(event) {
    event.preventDefault();
    setRegisterMessage("");

    if (registerPassword !== confirmPassword) {
      setRegisterMessage("As senhas não coincidem.");
      return;
    }

    setIsRegistering(true);

    try {
      const response = await fetch("http://127.0.0.1:5000/api/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: registerName,
          email: registerEmail,
          password: registerPassword,
          accept_privacy: acceptPrivacy,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setRegisterMessage(data.error || "Não foi possível criar a conta.");
        return;
      }

      setRegisterMessage(data.message);
      setRegisterName("");
      setRegisterEmail("");
      setRegisterPassword("");
      setConfirmPassword("");
      setAcceptPrivacy(false);
    } catch {
      setRegisterMessage(
        "Não foi possível conectar ao servidor. Verifique se o backend está ativo."
      );
    } finally {
      setIsRegistering(false);
    }
  }

  if (isRestoring) {
    return <main className="login-page" />;
  }

  if (user) {
  return (
    <>
      <Dashboard
        user={user}
        onUserUpdate={setUser}
        onLogout={handleLogout}
        onAccountDeleted={handleAccountDeleted}
        onOpenPrivacy={openPrivacy}
      />
      {privacyModal}
    </>
  );
}
  if (emailVerification) {
    const verification = EMAIL_VERIFICATION_RESULTS[emailVerification] || EMAIL_VERIFICATION_RESULTS.invalido;

    return (
      <main className="login-page verify-page">
        <section className="verify-card" aria-live="polite">
          <span
            className={`verify-icon ${verification.ok ? "is-ok" : "is-error"}`}
            aria-hidden="true"
          >
            {verification.ok ? "✓" : "!"}
          </span>
          <h1>{verification.title}</h1>
          <p>{verification.text}</p>
          <button className="verify-button" type="button" onClick={handleBackToLogin}>
            Ir para o login
          </button>
        </section>

        <SiteFooter onOpenPrivacy={openPrivacy} />
        {privacyModal}
      </main>
    );
  }

  if (showResetPassword) {
  return (
    <main className="login-page">
      <section className="login-content">
        <div className="intro">
          <h1>Encounter Hub</h1>
          <p>
            {resetCompleted
              ? "Sua senha foi atualizada."
              : "Defina uma nova senha para sua conta."}
          </p>
        </div>

        <div className="login-area">
          {!resetCompleted && (
            <form className="login-form" onSubmit={handleResetPassword}>
              <div className="form-heading">
                <span>Nova senha:</span>
              </div>

              <label className="sr-only" htmlFor="new-password">
                Nova senha
              </label>

              <input
                id="new-password"
                type="password"
                placeholder="Nova senha (mínimo 8 caracteres)"
                autoComplete="new-password"
                minLength={8}
                maxLength={1024}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
              />

              <label className="sr-only" htmlFor="confirm-new-password">
                Confirmar nova senha
              </label>

              <input
                id="confirm-new-password"
                type="password"
                placeholder="Confirmar nova senha"
                autoComplete="new-password"
                minLength={8}
                maxLength={1024}
                value={confirmNewPassword}
                onChange={(event) =>
                  setConfirmNewPassword(event.target.value)
                }
                required
              />

              {resetMessage && (
                <p role="status" aria-live="polite">
                  {resetMessage}
                </p>
              )}

              <button
                className="login-button"
                type="submit"
                disabled={isResettingPassword}
              >
                {isResettingPassword
                  ? "Salvando..."
                  : "Redefinir senha"}
              </button>
            </form>
          )}

          {resetCompleted && (
            <p role="status" aria-live="polite">
              {resetMessage}
            </p>
          )}

          <div className="signup-area">
            <button
              className="signup-button"
              type="button"
              onClick={handleBackToLogin}
            >
              Voltar ao login
            </button>
          </div>
        </div>
      </section>

      <div className="logo-area">
        <img
          className="encounter-logo"
          src="/src/assets/encounter-logo.png"
          alt="Símbolo dourado do Encounter Hub"
        />
      </div>

      <SiteFooter onOpenPrivacy={openPrivacy} />
      {privacyModal}
    </main>
  );
}

  if (showForgotPassword) {
  return (
    <main className="login-page">
      <section className="login-content">
        <div className="intro">
          <h1>Encounter Hub</h1>
          <p>Recupere o acesso à sua conta.</p>
        </div>

        <div className="login-area">
          <form className="login-form" onSubmit={handleRequestReset}>
            <div className="form-heading">
              <span>Esqueceu a senha?</span>
            </div>

            <label className="sr-only" htmlFor="forgot-email">
              E-mail
            </label>

            <input
              id="forgot-email"
              type="email"
              placeholder="Informe seu e-mail"
              autoComplete="email"
              maxLength={254}
              value={forgotEmail}
              onChange={(event) => setForgotEmail(event.target.value)}
              required
            />

            {forgotMessage && (
              <p role="status" aria-live="polite">
                {forgotMessage}
              </p>
            )}

            <button
              className="login-button"
              type="submit"
              disabled={isRequestingReset}
            >
              {isRequestingReset ? "Enviando..." : "Enviar instruções"}
            </button>
          </form>

          <div className="signup-area">
            <button
              className="signup-button"
              type="button"
              onClick={handleBackToLogin}
            >
              Voltar ao login
            </button>
          </div>
        </div>
      </section>

      <div className="logo-area">
        <img
          className="encounter-logo"
          src="/src/assets/encounter-logo.png"
          alt="Símbolo dourado do Encounter Hub"
        />
      </div>

      <SiteFooter onOpenPrivacy={openPrivacy} />
      {privacyModal}
    </main>
  );
}

  if (showRegister) {
    return (
      <main className="login-page">
        <section className="login-content">
          <div className="intro">
            <h1>Encounter Hub</h1>
            <p>
              Comece sua aventura.
              <br className="desktop-break" /> Crie sua conta!
            </p>
          </div>

          <div className="login-area">
            <form className="login-form" onSubmit={handleCreateAccount}>
              <div className="form-heading">
                <span>Criar conta:</span>
              </div>

              <label className="sr-only" htmlFor="register-name">
                Nome
              </label>
              <input
                id="register-name"
                name="name"
                type="text"
                placeholder="Nome"
                autoComplete="name"
                maxLength={20}
                value={registerName}
                onChange={(event) => setRegisterName(event.target.value)}
                required
              />

              <label className="sr-only" htmlFor="register-email">
                E-mail
              </label>
              <input
                id="register-email"
                name="email"
                type="email"
                placeholder="E-mail"
                autoComplete="email"
                maxLength={254}
                value={registerEmail}
                onChange={(event) => setRegisterEmail(event.target.value)}
                required
              />

              <label className="sr-only" htmlFor="register-password">
                Senha
              </label>
              <input
                id="register-password"
                name="password"
                type="password"
                placeholder="Senha (mínimo 8 caracteres)"
                autoComplete="new-password"
                minLength={8}
                value={registerPassword}
                onChange={(event) => setRegisterPassword(event.target.value)}
                required
              />

              <label className="sr-only" htmlFor="confirm-password">
                Confirmar senha
              </label>
              <input
                id="confirm-password"
                name="confirmPassword"
                type="password"
                placeholder="Confirmar senha"
                autoComplete="new-password"
                minLength={8}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />

              <label className="privacy-consent">
                <input
                  type="checkbox"
                  checked={acceptPrivacy}
                  onChange={(event) => setAcceptPrivacy(event.target.checked)}
                  required
                />
                <span>
                  Li e aceito a{" "}
                  <button
                    className="privacy-link"
                    type="button"
                    onClick={openPrivacy}
                  >
                    Política de Privacidade
                  </button>
                </span>
              </label>

              {registerMessage && (
                <p role="status" aria-live="polite">
                  {registerMessage}
                </p>
              )}

              <button
                className="login-button"
                type="submit"
                disabled={isRegistering}
              >
                {isRegistering ? "Criando conta..." : "Criar conta"}
              </button>
            </form>

            <div className="signup-area">
              <p>Já possui uma conta?</p>
              <button
                className="signup-button"
                type="button"
                onClick={() => {
                  setRegisterMessage("");
                  setShowRegister(false);
                }}
              >
                Voltar ao login
              </button>
            </div>
          </div>
        </section>

        <div className="logo-area">
          <img
            className="encounter-logo"
            src="/src/assets/encounter-logo.png"
            alt="Símbolo dourado do Encounter Hub"
          />
        </div>

        <SiteFooter onOpenPrivacy={openPrivacy} />
        {privacyModal}
      </main>
    );
  }

  return (
    <main className="login-page">
      <section className="login-content">
        <div className="intro">
          <h1>Encounter Hub</h1>
          <p>
            Traga seus mapas e suas fichas, a mesa é por
            <br className="desktop-break" /> nossa conta!
          </p>
        </div>

        
<div className="login-area">
  <form className="login-form" onSubmit={handleSubmit}>
    <div className="form-heading">
      <span>Entre:</span>
      <button
        className="forgot-link"
        type="button"
        onClick={handleForgotPassword}
      >
        Esqueceu a senha?
      </button>
    </div>

    <label className="sr-only" htmlFor="email">
      E-mail
    </label>
    <input
      id="email"
      name="email"
      type="email"
      placeholder="E-mail"
      autoComplete="email"
      required
    />

    <label className="sr-only" htmlFor="password">
      Senha
    </label>
    <input
      id="password"
      name="password"
      type="password"
      placeholder="Senha"
      autoComplete="current-password"
      required
    />

    {loginMessage && (
      <p role="alert" aria-live="polite">
        {loginMessage}
      </p>
    )}

    <button
      className="login-button"
      type="submit"
      disabled={isLoggingIn}
    >
      {isLoggingIn ? "Entrando..." : "Entrar"}
    </button>
  </form>

  <div className="signup-area">
    <p>Não possui uma conta?</p>
    <button
      className="signup-button"
      type="button"
      onClick={() => setShowRegister(true)}
    >
      Criar nova conta
    </button>
  </div>
</div>

      </section>

      <div className="logo-area">
        <img
          className="encounter-logo"
          src="/src/assets/encounter-logo.png"
          alt="Símbolo dourado do Encounter Hub"
        />
      </div>

      <SiteFooter onOpenPrivacy={openPrivacy} />
      {privacyModal}
    </main>
  );
}

export default App;