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
  tieneOrdenes: boolean;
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
      const nuevos = await api<Pagina>(`/eventos/mios?pagina=${pagina}&porPagina=${POR_PAGINA}`, { token: sesion.token });
      // Se eliminó el último de esta página: a la anterior.
      if (nuevos.items.length === 0 && pagina > 1) setPagina(pagina - 1);
      else setDatos(nuevos);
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
        <TarjetaMia key={e.id} evento={e} token={sesion.token} alCambiar={cargar} />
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

type Accion = 'publicar' | 'cancelar' | 'eliminar';

// Las tres no tienen vuelta atrás: se confirman con un texto que dice qué pasa.
const ACCIONES: Record<Accion, { metodo: 'PATCH' | 'DELETE'; ruta: string; boton: string; si: string; aviso: string }> = {
  publicar: {
    metodo: 'PATCH',
    ruta: '/publicar',
    boton: 'Publicar',
    si: 'Sí, publicar',
    aviso: 'Al publicar, el evento aparece en la web y ya no se puede volver a borrador. ¿Publicar ahora?',
  },
  cancelar: {
    metodo: 'PATCH',
    ruta: '/cancelar',
    boton: 'Cancelar evento',
    si: 'Sí, cancelar el evento',
    aviso:
      'Deja de venderse y sale de la web. Las compras se conservan, pero los reembolsos los gestionas tú por fuera del sistema. No se puede deshacer. ¿Cancelar el evento?',
  },
  eliminar: {
    metodo: 'DELETE',
    ruta: '',
    boton: 'Eliminar',
    si: 'Sí, eliminar',
    aviso: 'Se borran el evento, sus asientos y sus fotos. No se puede deshacer. ¿Eliminar?',
  },
};

function TarjetaMia({ evento, token, alCambiar }: { evento: EventoMio; token: string; alCambiar: () => Promise<void> }) {
  const [confirmando, setConfirmando] = useState<Accion | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ventas } = evento;
  const paso = evento.estado === 'PUBLICADO' && Date.parse(evento.inicio) <= Date.now();

  // Con compras o reservas no se puede eliminar; si ya pasó, tampoco cancelar.
  const acciones: Accion[] = [
    ...(evento.estado === 'BORRADOR' ? (['publicar'] as const) : []),
    ...(evento.estado === 'PUBLICADO' && !paso && evento.tieneOrdenes ? (['cancelar'] as const) : []),
    ...(evento.tieneOrdenes ? [] : (['eliminar'] as const)),
  ];

  async function ejecutar(accion: Accion) {
    const { metodo, ruta } = ACCIONES[accion];
    setEnviando(true);
    setError(null);
    try {
      await api(`/eventos/${evento.id}${ruta}`, { metodo, token });
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo completar la acción');
    }
    // También si falló: otra pestaña o una compra pudo cambiar lo que se puede hacer.
    await alCambiar();
    setConfirmando(null);
    setEnviando(false);
  }

  return (
    <article className="tarjeta evento-mio">
      <div className="evento-mio-cabecera">
        <h2>{evento.titulo}</h2>
        <span className={`insignia ${paso ? 'FINALIZADO' : evento.estado}`}>{paso ? 'Ya pasó' : ESTADO[evento.estado]}</span>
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
      {!confirmando && acciones.length > 0 && (
        <div className="acciones">
          {acciones.map((a) => (
            <button key={a} className={a === 'publicar' ? 'boton' : 'boton secundario'} onClick={() => setConfirmando(a)}>
              {ACCIONES[a].boton}
            </button>
          ))}
        </div>
      )}
      {confirmando && (
        <div className="mensaje aviso">
          <p>{ACCIONES[confirmando].aviso}</p>
          <div className="acciones">
            <button className="boton" disabled={enviando} onClick={() => ejecutar(confirmando)}>
              {enviando ? 'Un momento…' : ACCIONES[confirmando].si}
            </button>
            <button className="boton secundario" disabled={enviando} onClick={() => setConfirmando(null)}>
              Volver
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
