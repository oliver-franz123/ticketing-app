'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ErrorApi } from '../../../lib/api';
import { aCentavos, aHoraBolivia, deHoraBolivia, etiquetaFila } from '../../../lib/formato';
import type { Sesion } from '../../../lib/sesion';
import { IconoFlecha } from '../../iconos';
import { SelectorCiudad } from '../../lista-eventos';
import { ConAccesoOrganizador } from '../acceso';

type Recinto = { id: string; nombre: string; direccion: string };
// Texto, como lo escribe la persona: se convierte al enviar.
type Zona = { clave: number; nombre: string; precio: string; filas: string; columnas: string };

// Los mismos topes que apps/api/src/catalogo/limites.ts, para avisar antes de enviar.
const MAX_ASIENTOS = 15_000;
const MAX_ZONAS = 10;
const MAX_PRECIO_CENTAVOS = 10_000_000;
const NUEVO = 'nuevo';

export default function NuevoEvento() {
  return <ConAccesoOrganizador>{(sesion) => <Formulario sesion={sesion} />}</ConAccesoOrganizador>;
}

function Formulario({ sesion }: { sesion: Sesion }) {
  const router = useRouter();
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [inicio, setInicio] = useState('');
  const [ventaInicio, setVentaInicio] = useState(() => aHoraBolivia(new Date()));
  const [ciudad, setCiudad] = useState('cochabamba');
  const [recintos, setRecintos] = useState<Recinto[] | null>(null);
  const [recintoId, setRecintoId] = useState('');
  const [recintoNuevo, setRecintoNuevo] = useState({ nombre: '', direccion: '' });
  const [zonas, setZonas] = useState<Zona[]>([{ clave: 0, nombre: 'General', precio: '', filas: '10', columnas: '10' }]);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let vigente = true;
    setRecintos(null);
    setRecintoId('');
    api<{ items: Recinto[] }>(`/recintos?ciudad=${encodeURIComponent(ciudad)}`)
      .then(({ items }) => {
        if (!vigente) return;
        setRecintos(items);
        // Sin recintos en la ciudad, lo único posible es crear uno.
        setRecintoId(items[0]?.id ?? NUEVO);
      })
      .catch((e) => vigente && setError(e instanceof ErrorApi ? e.message : 'No se pudieron cargar los recintos'));
    return () => {
      vigente = false;
    };
  }, [ciudad]);

  const cambiarZona = (clave: number, cambio: Partial<Zona>) =>
    setZonas((prev) => prev.map((z) => (z.clave === clave ? { ...z, ...cambio } : z)));
  const agregarZona = () =>
    setZonas((prev) => [
      ...prev,
      { clave: Math.max(...prev.map((z) => z.clave)) + 1, nombre: '', precio: '', filas: '10', columnas: '10' },
    ]);

  // Filas que le tocan a cada zona: siguen de una a otra, como las numera la API.
  let siguienteFila = 1;
  const resumen = zonas.map((z) => {
    const filas = Number(z.filas) || 0;
    const columnas = Number(z.columnas) || 0;
    const desde = siguienteFila;
    siguienteFila += filas;
    if (!filas || !columnas) return { asientos: 0, texto: '' };
    const rango = filas === 1 ? `Fila ${etiquetaFila(desde)}` : `Filas ${etiquetaFila(desde)} a ${etiquetaFila(desde + filas - 1)}`;
    return { asientos: filas * columnas, texto: `${rango}, ${filas * columnas} asientos` };
  });
  const totalAsientos = resumen.reduce((s, r) => s + r.asientos, 0);

  function revisar(): string | null {
    if (Date.parse(deHoraBolivia(inicio)) <= Date.now()) return 'El evento tiene que ser en el futuro.';
    if (inicio <= ventaInicio) return 'La venta tiene que abrir antes del inicio del evento.';
    for (const z of zonas) {
      const centavos = aCentavos(z.precio);
      if (centavos === null) return `El precio de «${z.nombre.trim()}» no es válido. Escríbelo como 150 o 150,50.`;
      if (centavos > MAX_PRECIO_CENTAVOS) return `El precio de «${z.nombre.trim()}» no puede pasar de Bs 100.000.`;
    }
    if (new Set(zonas.map((z) => z.nombre.trim().toLowerCase())).size < zonas.length) {
      return 'Dos zonas no pueden tener el mismo nombre.';
    }
    if (totalAsientos > MAX_ASIENTOS) return 'El evento no puede tener más de 15.000 asientos.';
    return null;
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const problema = revisar();
    setError(problema);
    if (problema) return;
    setEnviando(true);
    try {
      let recinto = recintoId;
      if (recinto === NUEVO) {
        const creado = await api<Recinto>('/recintos', {
          metodo: 'POST',
          token: sesion.token,
          body: { ...recintoNuevo, ciudad },
        });
        recinto = creado.id;
        // Si después falla el evento, el reintento usa este recinto en vez de
        // chocar con el que se acaba de crear.
        setRecintos((prev) => [...(prev ?? []), creado]);
        setRecintoId(creado.id);
      }
      const { id } = await api<{ id: string }>('/eventos', {
        metodo: 'POST',
        token: sesion.token,
        body: {
          titulo,
          descripcion,
          recintoId: recinto,
          inicio: deHoraBolivia(inicio),
          ventaInicio: deHoraBolivia(ventaInicio),
          zonas: zonas.map((z) => ({
            nombre: z.nombre,
            precioCentavos: aCentavos(z.precio),
            filas: Number(z.filas),
            columnas: Number(z.columnas),
          })),
        },
      });
      // El permiso de subida necesita que el evento exista: las fotos van después.
      router.push(`/organizador/${id}/imagenes`);
    } catch (err) {
      setError(err instanceof ErrorApi ? err.message : 'No se pudo crear el evento');
      setEnviando(false);
    }
  }

  return (
    <div className="pagina-angosta ancha">
      <Link href="/organizador" className="enlace-acento volver">
        <IconoFlecha />
        Volver a mis eventos
      </Link>
      <h1>Crear evento</h1>
      <p className="suave">Se guarda como borrador. Después agregas las fotos y lo publicas cuando esté listo.</p>

      <form className="pila" onSubmit={enviar}>
        <fieldset className="tarjeta pila-campos">
          <legend>Datos del evento</legend>
          <label>
            Título
            <input value={titulo} onChange={(e) => setTitulo(e.target.value)} required maxLength={200} />
          </label>
          <label>
            Descripción (opcional)
            <textarea
              className="texto"
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Qué van a ver, quiénes se presentan, desde qué edad se puede entrar…"
              maxLength={3000}
            />
          </label>
          <div className="campos-dos">
            <label>
              Fecha y hora del evento
              <input type="datetime-local" value={inicio} onChange={(e) => setInicio(e.target.value)} required />
            </label>
            <label>
              Apertura de la venta
              <input
                type="datetime-local"
                value={ventaInicio}
                onChange={(e) => setVentaInicio(e.target.value)}
                required
              />
            </label>
          </div>
          <span className="ayuda-campo">Las dos en hora de Bolivia.</span>
        </fieldset>

        <fieldset className="tarjeta pila-campos">
          <legend>Lugar</legend>
          <SelectorCiudad valor={ciudad} cambiar={setCiudad} />
          <label>
            Recinto
            <select value={recintoId} onChange={(e) => setRecintoId(e.target.value)} required disabled={!recintos}>
              {!recintos && <option value="">Cargando recintos…</option>}
              {recintos?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nombre} · {r.direccion}
                </option>
              ))}
              {recintos && <option value={NUEVO}>Agregar un recinto nuevo…</option>}
            </select>
          </label>
          {recintoId === NUEVO && (
            <div className="campos-dos">
              <label>
                Nombre del recinto
                <input
                  value={recintoNuevo.nombre}
                  onChange={(e) => setRecintoNuevo({ ...recintoNuevo, nombre: e.target.value })}
                  required
                  maxLength={120}
                />
              </label>
              <label>
                Dirección
                <input
                  value={recintoNuevo.direccion}
                  onChange={(e) => setRecintoNuevo({ ...recintoNuevo, direccion: e.target.value })}
                  required
                  maxLength={200}
                />
              </label>
            </div>
          )}
        </fieldset>

        <fieldset className="tarjeta pila-campos">
          <legend>Zonas y precios</legend>
          <p className="suave">Empieza por la zona más cercana al escenario.</p>
          {zonas.map((z, i) => (
            <div className="zona-campos" key={z.clave} role="group" aria-label={`Zona ${i + 1}`}>
              <label className="zona-nombre">
                Nombre de la zona
                <input
                  value={z.nombre}
                  onChange={(e) => cambiarZona(z.clave, { nombre: e.target.value })}
                  placeholder="Platea"
                  required
                  maxLength={60}
                />
              </label>
              <label>
                Precio (Bs)
                <input
                  value={z.precio}
                  onChange={(e) => cambiarZona(z.clave, { precio: e.target.value })}
                  inputMode="decimal"
                  placeholder="150,50"
                  required
                />
              </label>
              <label>
                Filas
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={z.filas}
                  onChange={(e) => cambiarZona(z.clave, { filas: e.target.value })}
                  required
                />
              </label>
              <label>
                Asientos por fila
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={z.columnas}
                  onChange={(e) => cambiarZona(z.clave, { columnas: e.target.value })}
                  required
                />
              </label>
              <div className="zona-pie">
                <span className="ayuda-campo">{resumen[i].texto}</span>
                {zonas.length > 1 && (
                  <button
                    type="button"
                    className="enlace"
                    aria-label={`Quitar la zona ${z.nombre || i + 1}`}
                    onClick={() => setZonas((prev) => prev.filter((x) => x.clave !== z.clave))}
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="zona-pie">
            <strong>Total: {totalAsientos.toLocaleString('es-BO')} asientos</strong>
            {zonas.length < MAX_ZONAS && (
              <button type="button" className="enlace" onClick={agregarZona}>
                Agregar otra zona
              </button>
            )}
          </div>
        </fieldset>

        {error && (
          <p className="mensaje error" role="alert">
            {error}
          </p>
        )}
        <button className="boton ancho grande" disabled={enviando || !recintoId}>
          {enviando ? 'Guardando…' : 'Guardar y agregar fotos'}
        </button>
      </form>
    </div>
  );
}
