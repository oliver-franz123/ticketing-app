'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type ChangeEvent, useCallback, useEffect, useState } from 'react';
import { api, ErrorApi } from '../../../../lib/api';
import type { Sesion } from '../../../../lib/sesion';
import { IconoFlecha } from '../../../iconos';
import { ConAccesoOrganizador } from '../../acceso';

type Imagen = { id: string; miniatura: string; grande: string };
type Datos = { titulo: string; maximo: number; items: Imagen[] };
type Permiso = { imagenId: string; url: string; campos: Record<string, string> };

const TIPOS = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;

export default function ImagenesEvento() {
  return <ConAccesoOrganizador>{(sesion) => <Gestor sesion={sesion} />}</ConAccesoOrganizador>;
}

const mensajeDe = (e: unknown, porDefecto: string) => (e instanceof ErrorApi ? e.message : porDefecto);

function Gestor({ sesion: { token } }: { sesion: Sesion }) {
  const { id } = useParams<{ id: string }>();
  const ruta = `/eventos/${id}/imagenes`;
  const [datos, setDatos] = useState<Datos | null>(null);
  const [errores, setErrores] = useState<string[]>([]);
  const [progreso, setProgreso] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setDatos(await api<Datos>(ruta, { token }));
    } catch (e) {
      setErrores([mensajeDe(e, 'No se pudieron cargar las imágenes')]);
    }
  }, [ruta, token]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // 1) permiso firmado de la API, 2) el archivo va directo a Cloudinary,
  // 3) la API verifica la firma de la respuesta y guarda la referencia.
  async function subirUna(archivo: File) {
    const { imagenId, url, campos } = await api<Permiso>(`${ruta}/permiso`, { metodo: 'POST', token });
    const formulario = new FormData();
    for (const [campo, valor] of Object.entries(campos)) formulario.append(campo, valor);
    formulario.append('file', archivo);
    let r: Response;
    try {
      r = await fetch(url, { method: 'POST', body: formulario });
    } catch {
      throw new ErrorApi(0, 'se cortó la conexión. Inténtalo de nuevo');
    }
    if (!r.ok) throw new ErrorApi(r.status, 'el servicio de imágenes la rechazó. Prueba con otra foto');
    const { version, signature } = (await r.json()) as { version: number; signature: string };
    setDatos(await api<Datos>(ruta, { metodo: 'POST', token, body: { imagenId, version, firma: signature } }));
  }

  async function elegir(e: ChangeEvent<HTMLInputElement>) {
    const archivos = [...(e.target.files ?? [])];
    // Permite volver a elegir el mismo archivo si falló.
    e.target.value = '';
    const problemas: string[] = [];
    setErrores([]);
    // De a una: en una red móvil, varias a la vez se pelean por la conexión.
    for (const [i, archivo] of archivos.entries()) {
      setProgreso(`Subiendo ${i + 1} de ${archivos.length}…`);
      try {
        if (!TIPOS.includes(archivo.type)) throw new ErrorApi(0, 'tiene que ser JPG, PNG o WebP');
        if (archivo.size > MAX_BYTES) throw new ErrorApi(0, 'pesa más de 10 MB');
        await subirUna(archivo);
      } catch (err) {
        problemas.push(`${archivo.name}: ${mensajeDe(err, 'no se pudo subir')}`);
      }
    }
    setErrores(problemas);
    setProgreso(null);
  }

  async function cambiar(accion: () => Promise<unknown>) {
    setErrores([]);
    setProgreso('Guardando…');
    try {
      await accion();
    } catch (e) {
      setErrores([mensajeDe(e, 'No se pudo guardar')]);
    }
    await cargar();
    setProgreso(null);
  }

  const mover = (desde: number, hasta: number) => {
    const ids = datos!.items.map((i) => i.id);
    ids.splice(hasta, 0, ...ids.splice(desde, 1));
    return cambiar(() => api(`${ruta}/orden`, { metodo: 'PUT', token, body: { ids } }));
  };
  const quitar = (imagen: Imagen) => {
    if (!window.confirm('¿Quitar esta foto? No se puede deshacer.')) return;
    return cambiar(() => api(`${ruta}/${imagen.id}`, { metodo: 'DELETE', token }));
  };

  const ocupado = progreso !== null;
  const lleno = !!datos && datos.items.length >= datos.maximo;

  return (
    <div className="pagina-angosta ancha">
      <Link href="/organizador" className="enlace-acento volver">
        <IconoFlecha />
        Volver a mis eventos
      </Link>
      <h1>Fotos del evento</h1>
      {datos && (
        <p className="suave">
          {datos.titulo}. La primera foto es la portada; las demás se ven en la página del evento. Si no subes ninguna,
          usamos una portada de muestra.
        </p>
      )}

      {datos && (
        <div className="tarjeta subida">
          <label className={`boton ${ocupado || lleno ? 'deshabilitado' : ''}`}>
            {progreso ?? 'Elegir fotos'}
            <input
              className="solo-lectores"
              type="file"
              accept={TIPOS.join(',')}
              multiple
              disabled={ocupado || lleno}
              onChange={elegir}
            />
          </label>
          <span className="ayuda-campo" aria-live="polite">
            {datos.items.length} de {datos.maximo} fotos. JPG, PNG o WebP, hasta 10 MB cada una.
          </span>
        </div>
      )}

      {errores.length > 0 && (
        <div className="mensaje error" role="alert">
          {errores.map((e) => (
            <p key={e}>{e}</p>
          ))}
          {!datos && (
            <button type="button" className="enlace" onClick={cargar}>
              Reintentar
            </button>
          )}
        </div>
      )}

      <ul className="fotos">
        {datos?.items.map((imagen, i) => (
          <li key={imagen.id} className="tarjeta">
            <img src={imagen.miniatura} alt={`Foto ${i + 1}`} loading="lazy" />
            {i === 0 && <span className="insignia PUBLICADO">Portada</span>}
            <div className="fotos-acciones">
              {i > 0 && (
                <button type="button" className="enlace" disabled={ocupado} onClick={() => mover(i, 0)}>
                  Usar de portada
                </button>
              )}
              {i > 1 && (
                <button type="button" className="enlace" disabled={ocupado} onClick={() => mover(i, i - 1)}>
                  Mover antes
                </button>
              )}
              <button type="button" className="enlace" disabled={ocupado} onClick={() => quitar(imagen)}>
                Quitar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
