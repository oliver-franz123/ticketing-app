'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, ErrorApi } from '../../lib/api';
import { formatearFecha, formatearMonto } from '../../lib/formato';
import type { Sesion } from '../../lib/sesion';
import { IconoCalendario, IconoUbicacion } from '../iconos';
import { ConAccesoOrganizador } from './acceso';

type EventoMio = {
  id: string;
  titulo: string;
  inicio: string;
  ventaInicio: string;
  estado: 'BORRADOR' | 'PUBLICADO' | 'CANCELADO' | 'FINALIZADO';
  recinto: { nombre: string };
  ciudad: { nombre: string };
  ventas: { total: number; vendidos: number; reservados: number; libres: number; recaudacionCentavos: number };
};
type Pagina = { items: EventoMio[]; total: number };

const POR_PAGINA = 20;
const ESTADO = { BORRADOR: 'Borrador', PUBLICADO: 'Publicado', CANCELADO: 'Cancelado', FINALIZADO: 'Finalizado' };

export default function Organizador() {
  return <ConAccesoOrganizador>{(sesion) => <MisEventos sesion={sesion} />}</ConAccesoOrganizador>;
}

function MisEventos({ sesion }: { sesion: Sesion }) {
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Pagina | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      setDatos(
        await api<Pagina>(`/eventos/mios?pagina=${pagina}&porPagina=${POR_PAGINA}`, { token: sesion.token }),
      );
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudieron cargar tus eventos');
    }
  }, [pagina, sesion.token]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const paginas = Math.max(1, Math.ceil((datos?.total ?? 0) / POR_PAGINA));

  return (
    <div className="pagina-organizador">
      <div className="seccion-cabecera">
        <h1>{sesion.rol === 'ADMIN' ? 'Todos los eventos' : 'Mis eventos'}</h1>
        <Link href="/organizador/nuevo" className="boton">
          Crear evento
        </Link>
      </div>

      {error && (
        <div className="mensaje error" role="alert">
          {error}{' '}
          <button type="button" className="enlace" onClick={cargar}>
            Reintentar
          </button>
        </div>
      )}
      {!datos && !error && <p className="suave">Cargando tus eventos…</p>}
      {datos?.total === 0 && (
        <p className="vacio">
          <strong>Todavía no tienes eventos</strong>
          Crea el primero: queda como borrador hasta que lo publiques.
        </p>
      )}
      {datos?.items.map((e) => (
        <TarjetaMia key={e.id} evento={e} token={sesion.token} alPublicar={cargar} />
      ))}

      {paginas > 1 && (
        <nav className="paginas" aria-label="Páginas">
          <button className="boton secundario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
            Anterior
          </button>
          <span>
            Página {pagina} de {paginas}
          </span>
          <button className="boton secundario" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>
            Siguiente
          </button>
        </nav>
      )}
    </div>
  );
}

function TarjetaMia({ evento, token, alPublicar }: { evento: EventoMio; token: string; alPublicar: () => Promise<void> }) {
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ventas } = evento;

  async function publicar() {
    setEnviando(true);
    setError(null);
    try {
      await api(`/eventos/${evento.id}/publicar`, { metodo: 'PATCH', token });
      await alPublicar();
      setConfirmando(false);
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo publicar');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <article className="tarjeta evento-mio">
      <div className="evento-mio-cabecera">
        <h2>{evento.titulo}</h2>
        <span className={`insignia ${evento.estado}`}>{ESTADO[evento.estado]}</span>
      </div>
      <ul className="meta">
        <li>
          <IconoCalendario />
          {formatearFecha(evento.inicio)} · venta desde {formatearFecha(evento.ventaInicio)}
        </li>
        <li>
          <IconoUbicacion />
          {evento.recinto.nombre}, {evento.ciudad.nombre}
        </li>
      </ul>

      {evento.estado === 'BORRADOR' ? (
        <p className="suave">{ventas.total} asientos. Nadie más lo ve hasta que lo publiques.</p>
      ) : (
        <dl className="ventas">
          <div>
            <dt>Vendidos</dt>
            <dd>
              {ventas.vendidos} <small>de {ventas.total}</small>
            </dd>
          </div>
          <div>
            <dt>Reservados</dt>
            <dd>{ventas.reservados}</dd>
          </div>
          <div>
            <dt>Libres</dt>
            <dd>{ventas.libres}</dd>
          </div>
          <div>
            <dt>Recaudación</dt>
            <dd>{formatearMonto(ventas.recaudacionCentavos)}</dd>
          </div>
        </dl>
      )}

      {error && (
        <p className="mensaje error" role="alert">
          {error}
        </p>
      )}
      <div className="acciones">
        <Link href={`/organizador/${evento.id}/imagenes`} className="enlace-acento">
          Fotos
        </Link>
        {evento.estado === 'PUBLICADO' && (
          <Link href={`/eventos/${evento.id}`} className="enlace-acento">
            Ver la página del evento
          </Link>
        )}
      </div>
      {evento.estado === 'BORRADOR' && !confirmando && (
        <button className="boton" onClick={() => setConfirmando(true)}>
          Publicar
        </button>
      )}
      {evento.estado === 'BORRADOR' && confirmando && (
        <div className="mensaje aviso">
          <p>Al publicar, el evento aparece en la web y ya no se puede volver a borrador. ¿Publicar ahora?</p>
          <div className="acciones">
            <button className="boton" disabled={enviando} onClick={publicar}>
              {enviando ? 'Publicando…' : 'Sí, publicar'}
            </button>
            <button className="boton secundario" disabled={enviando} onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
