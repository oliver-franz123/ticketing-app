'use client';

import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { api, ErrorApi } from '../../lib/api';
import { guardarToken, type Sesion, useSesion } from '../../lib/sesion';

// Puerta de las páginas del panel: muestra el contenido solo a ORGANIZADOR y
// ADMIN. Es comodidad, no seguridad: la API revisa el rol en cada petición.
export function ConAccesoOrganizador({ children }: { children: (sesion: Sesion) => ReactNode }) {
  const sesion = useSesion();

  if (sesion === undefined) return <p className="suave">Cargando…</p>;
  if (sesion && (sesion.rol === 'ORGANIZADOR' || sesion.rol === 'ADMIN')) return children(sesion);
  return (
    <div className="pagina-angosta">
      <h1>Organiza tu evento en YaKache</h1>
      <p>Crea tu evento, define las zonas y los precios, y empieza a vender entradas con asiento numerado.</p>
      {sesion === null && (
        <p className="mensaje aviso">
          Para empezar, <Link href="/login">ingresa</Link> o <Link href="/registro">crea una cuenta</Link>.
        </p>
      )}
      {sesion?.rol === 'COMPRADOR' && <Activar token={sesion.token} />}
      {sesion?.rol === 'VALIDADOR' && (
        <p className="mensaje aviso">Una cuenta de validador no puede organizar eventos. Usa otra cuenta.</p>
      )}
    </div>
  );
}

function Activar({ token }: { token: string }) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function activar() {
    setEnviando(true);
    setError(null);
    try {
      // El rol viaja en el token: hay que reemplazar el de comprador.
      guardarToken((await api<{ token: string }>('/auth/organizador', { metodo: 'POST', token })).token);
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo activar la cuenta');
      setEnviando(false);
    }
  }

  return (
    <div className="tarjeta">
      <h2>Activa tu cuenta de organizador</h2>
      <p className="mensaje aviso">
        Esta cuenta <strong>dejará de poder comprar entradas</strong> y no se puede deshacer. Si tienes una reserva sin
        pagar, págala antes. Para seguir comprando, usa otra cuenta.
      </p>
      {error && (
        <p className="mensaje error" role="alert">
          {error}
        </p>
      )}
      <button className="boton ancho" disabled={enviando} onClick={activar}>
        {enviando ? 'Activando…' : 'Activar y organizar eventos'}
      </button>
    </div>
  );
}
