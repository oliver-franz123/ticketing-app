import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Sin el botón flotante de Next en `npm run dev`: tapa la web en la demo.
  // Los errores de compilación y de ejecución se siguen mostrando.
  devIndicators: false,
};

export default nextConfig;
