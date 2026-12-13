// *.yml imports are parsed at build time by the Vite plugin in vite.config.mts; check the shape.
declare module '*.yml' {
  const data: unknown;
  export default data;
}
