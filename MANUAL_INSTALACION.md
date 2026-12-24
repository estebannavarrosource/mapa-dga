# Manual de instalación — Visor ciudadano de calidad de aguas

Visor web liviano con mapa (MapLibre GL JS) y gráficos de series de tiempo, construido con Next.js 16 y React 19. Lee un Excel consolidado de monitoreo y lo convierte en archivos JSON estáticos que el navegador carga bajo demanda.

## 1. Requisitos

| Herramienta | Versión recomendada | Para qué |
| --- | --- | --- |
| Node.js | 20 o superior (probado con 24) | Ejecutar Next.js y el script de datos |
| pnpm | 9 o superior (el proyecto declara `pnpm@12`) | Instalar dependencias |
| Git | cualquiera reciente | Clonar el repositorio |
| Conexión a internet | — | Teselas del mapa base (OpenFreeMap) y relieve |

Instalar pnpm si no lo tienes:

```bash
corepack enable
corepack prepare pnpm@latest --activate
```

## 2. Instalación local

```bash
git clone https://github.com/estebannavarrosource/mapa-dga.git
cd mapa-dga
pnpm install
pnpm dev
```

Abre `http://localhost:3000`. El visor ya incluye los datos procesados en `public/data`, por lo que funciona sin pasos adicionales.

> La dependencia `xlsx` se instala desde el CDN oficial de SheetJS (versión 0.20.3 con parches de seguridad), no desde npm. Se necesita acceso a `cdn.sheetjs.com` durante `pnpm install`.

## 3. Comandos disponibles

| Comando | Descripción |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo en el puerto 3000 |
| `pnpm build` | Compilación de producción |
| `pnpm start` | Sirve la compilación de producción |
| `pnpm build:data` | Regenera los JSON a partir del Excel en `data/` |

## 4. Actualizar los datos

Los datos del visor salen del Excel guardado en `data/`.

1. Reemplaza el archivo `.xlsx` de la carpeta `data/` (debe haber solo uno). Debe conservar las hojas `PuntosMonitoreo`, `DatosMonitoreo` y `Limites`.
2. Ejecuta:

   ```bash
   pnpm build:data
   ```

3. Revisa en la consola el resumen (puntos, mediciones, límites numéricos).
4. Verifica el visor con `pnpm dev` y publica los cambios.

El script genera en `public/data/`:

| Archivo | Contenido |
| --- | --- |
| `meta.json` | Catálogo de estaciones, parámetros y organismos |
| `stations.geojson` | Puntos con coordenadas válidas (WGS84) |
| `summary.json` | Parámetros presentes por estación, usado por los filtros |
| `h/<id>.json` | Historial de cada estación, cargado solo al abrir su ficha |

Criterios del procesamiento:

- Las coordenadas se convierten a WGS84 con `proj4`; las inválidas se descartan y esas estaciones solo aparecen en el buscador.
- No se corrigen ni inventan valores: unidades, comparadores (`<`, `>`) y valores originales se conservan.

## 5. Estructura del proyecto

```
app/                  Layout, estilos globales y página principal
components/visor/     Mapa, filtros, ficha de estación, gráfico, buscador y capas
lib/                  Carga de datos (SWR), formato, descripciones de parámetros y CSV
scripts/build-data.mjs  Conversión del Excel a JSON
data/                 Excel fuente
public/data/          JSON generados que consume el visor
public/maplibre/      Worker de MapLibre servido como archivo propio
```

## 6. Despliegue en Vercel

1. Sube el repositorio a GitHub.
2. En Vercel, elige **Add New → Project** e importa el repositorio.
3. Framework: Next.js (detección automática). No requiere variables de entorno ni base de datos.
4. Pulsa **Deploy**.

Los archivos de `public/data` van en el repositorio, así que cada despliegue publica los datos vigentes. Si actualizas el Excel, ejecuta `pnpm build:data` y haz commit de los cambios en `public/data` antes de publicar.

### Otros servidores

```bash
pnpm build
pnpm start            # puerto 3000; usa PORT=8080 pnpm start para cambiarlo
```

Requiere Node.js 20+ en el servidor. También funciona detrás de Nginx o similar como proxy hacia el puerto de Next.js.

## 7. Mapa base y capas

- El mapa base usa estilos de OpenFreeMap (`positron` y `liberty`), sin clave de API.
- La capa de relieve usa teselas Terrarium públicas de AWS.
- Sin internet el visor abre, pero el mapa base y el relieve no cargan.
- Para usar otro proveedor de teselas, cambia las URL en `components/visor/map-view.tsx` (constante `STYLE_URL` y fuente de relieve).

## 8. Worker de MapLibre

El archivo `public/maplibre/maplibre-gl-worker.mjs` es una copia del worker de la librería. Se sirve desde el mismo origen para evitar errores de carga (`Worker failed to load`) en entornos con vistas previas incrustadas.

Si actualizas `maplibre-gl`, vuelve a copiarlo:

```bash
cp node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs public/maplibre/maplibre-gl-worker.mjs
```

## 9. Solución de problemas

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| El mapa aparece en blanco | Sin conexión a `tiles.openfreemap.org` o worker desactualizado | Revisa la red y la consola del navegador; recopia el worker (sección 8) |
| Error `Worker failed to load` | El worker no se sirve desde `/maplibre/` | Verifica que exista `public/maplibre/maplibre-gl-worker.mjs` |
| `pnpm install` falla con `xlsx` | Bloqueo del CDN de SheetJS | Permite `cdn.sheetjs.com` o descarga el `.tgz` y apunta a él en `package.json` |
| `pnpm build:data` dice "No se encontró un .xlsx" | Carpeta `data/` vacía | Copia el Excel a `data/` |
| Faltan estaciones en el mapa | Coordenadas inválidas en el Excel | Corrígelas en el Excel y regenera; mientras tanto aparecen en el buscador |
| Puerto 3000 ocupado | Otro proceso en uso | `pnpm dev -p 3001` |

## 10. Notas de operación

- No hay base de datos ni API propia: todo es estático, por lo que el costo de hospedaje es mínimo y el visor es rápido en celulares.
- Cada estación carga su historial recién al seleccionarla, lo que mantiene liviana la carga inicial (alrededor de 3 MB de datos en total).
- El botón de descarga exporta las estaciones filtradas a CSV desde el navegador, sin pasar por un servidor.
