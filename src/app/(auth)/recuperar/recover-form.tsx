"use client";

import { useState } from "react";
import Link from "next/link";
import { authClient } from "@/lib/auth/client";

export function RecoverForm({ mail, token, expired }: { mail: boolean; token?: string; expired: boolean }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(
    expired ? "El enlace venció o ya se usó. Pide uno nuevo." : null
  );
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    const { error: failure } = token
      ? await authClient.resetPassword({ newPassword: value, token })
      : await authClient.requestPasswordReset({ email: value, redirectTo: "/recuperar" });
    setLoading(false);
    if (failure) {
      setError(
        failure.status === 429
          ? "Demasiados intentos. Espera unos minutos."
          : token
            ? "No se pudo guardar. El enlace venció o ya se usó."
            : "No se pudo enviar el correo. Intenta de nuevo."
      );
      return;
    }
    setDone(true);
  }

  return (
    <div className="zx-card">
      <h1 className="zx-title">{token ? "Contraseña nueva" : "Recuperar acceso"}</h1>
      {done ? (
        <p className="zx-signup" role="status">
          {token
            ? "Listo. Ya puedes entrar con tu contraseña nueva."
            : "Si ese correo tiene una cuenta, le enviamos un enlace para elegir otra contraseña."}
        </p>
      ) : token || mail ? (
        <form onSubmit={onSubmit} className="zx-form">
          <div className="zx-field">
            <label htmlFor="recover">{token ? "Contraseña nueva" : "Correo"}</label>
            <input
              id="recover"
              type={token ? "password" : "email"}
              autoComplete={token ? "new-password" : "username"}
              minLength={token ? 8 : undefined}
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <button className="zx-submit" type="submit" disabled={loading}>
            {loading ? "Un momento…" : token ? "Guardar" : "Enviar enlace"}
          </button>
          {error && <p className="zx-error" role="alert">{error}</p>}
        </form>
      ) : (
        <p className="zx-signup">
          Pide al propietario o a un administrador de tu negocio que te ponga una contraseña nueva en
          Ajustes → Equipo.
        </p>
      )}
      <p className="zx-signup">
        <Link href="/login">Volver a iniciar sesión</Link>
      </p>
    </div>
  );
}
