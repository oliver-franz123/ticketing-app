'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ErrorApi } from '../../../lib/api';
import { formatearFecha, formatearMonto } from '../../../lib/formato';
import { portadaDe } from '../../../lib/portada';
import { IconoCalendario, IconoFlecha, IconoReloj, IconoUbicacion } from '../../iconos';

type Imagen = { id: string; miniatura: string; grande: string };
type Detalle = {
  id: string;
  titulo: string;
  descripcion: string | null;
  inicio: string;
  ventaInicio: string;
  estado: 'PUBLICADO' | 'CANCELADO' | 'FINALIZADO';
  recinto: { nombre: string; direccion: string };
  ciudad: { nombre: string };
  zonas: { id: string; nombre: string; precioCentavos: number }[];
  imagenes: Imagen[];
};

export default function DetalleEvento() {
  const { id } = useParams<{ id: string }>();
  const [evento, setEvento] = useState<Detalle | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      setEvento(await api<Detalle>(`/eventos/${id}`));
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo cargar el evento');
    }
  }, [id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <div className="pagina-detalle">
      <Link href="/" className="enlace-acento volver">
        <IconoFlecha />
        Volver a los eventos
      </Link>
      {error && (
        <div className="mensaje error" role="alert">
          {error}{' '}
          <button type="button" className="enlace" onClick={cargar}>
            Reintentar
          </button>
        </div>
      )}
      {!evento && !error && (
        <div aria-busy="true">
          <span className="solo-lectores">Cargando el evento…</span>
          <div className="galeria-principal esqueleto" />
        </div>
      )}
      {evento && (
        <>
          <Galeria titulo={evento.titulo} imagenes={evento.imagenes} />
          <div className="detalle-columnas">
            <div>
              <h1>{evento.titulo}</h1>
              <ul className="meta">
                <li>
                  <IconoCalendario />
                  {formatearFecha(evento.inicio)}
                </li>
                <li>
                  <IconoUbicacion />
                  {evento.recinto.nombre}, {evento.recinto.direccion}, {evento.ciudad.nombre}
                </li>
                {Date.parse(evento.ventaInicio) > Date.now() && (
                  <li>
                    <IconoReloj />
                    La venta abre el {formatearFecha(evento.ventaInicio)}
                  </li>
                )}
              </ul>
              {evento.descripcion && <p className="descripcion">{evento.descripcion}</p>}
            </div>
            <aside className="tarjeta">
              <h2>Precios</h2>
              <ul className="precios">
                {evento.zonas.map((z) => (
                  <li key={z.id}>
                    <span>{z.nombre}</span>
                    <strong>{formatearMonto(z.precioCentavos)}</strong>
                  </li>
                ))}
              </ul>
              {evento.estado === 'PUBLICADO' && Date.parse(evento.inicio) > Date.now() ? (
                <Link href={`/eventos/${evento.id}/asientos`} className="boton ancho grande">
                  Elegir asientos
                </Link>
              ) : (
                <p className="mensaje aviso">
                  {evento.estado === 'CANCELADO' ? 'Este evento se canceló.' : 'La venta cerró: el evento ya empezó.'}
                </p>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

// <img> y no next/image: Cloudinary ya entrega el tamaño y el formato justos, y
// optimizarlas otra vez gastaría la cuota de Vercel.
function Galeria({ titulo, imagenes }: { titulo: string; imagenes: Imagen[] }) {
  const [actual, setActual] = useState(0);
  // Si Cloudinary no responde, la portada de muestra en vez de una imagen rota.
  const [fallidas, setFallidas] = useState<ReadonlySet<string>>(new Set());
  const imagen = imagenes[actual];
  const usarRespaldo = !imagen || fallidas.has(imagen.id);

  return (
    <div className="galeria">
      <div className="galeria-principal">
        <img className="galeria-fondo" src={usarRespaldo ? portadaDe(titulo) : imagen.miniatura} alt="" />
        <img
          // Con otra key, al cambiar de foto no queda la anterior sobre el fondo nuevo.
          key={imagen?.id}
          className="galeria-foto"
          src={usarRespaldo ? portadaDe(titulo) : imagen.grande}
          alt={usarRespaldo ? '' : `${titulo}, foto ${actual + 1} de ${imagenes.length}`}
          onError={() => imagen && setFallidas((prev) => new Set(prev).add(imagen.id))}
        />
      </div>
      {imagenes.length > 1 && (
        <div className="galeria-tira">
          {imagenes.map((i, n) => (
            <button
              key={i.id}
              type="button"
              aria-label={`Ver la foto ${n + 1} de ${imagenes.length}`}
              aria-pressed={n === actual}
              onClick={() => setActual(n)}
            >
              <img src={i.miniatura} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
