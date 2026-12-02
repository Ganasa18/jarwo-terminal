// Vite's `?raw` imports: the file's text.
declare module "*?raw" {
  const text: string;
  export default text;
}

// Vite's `?worker` imports: a Worker constructor.
declare module "*?worker" {
  const WorkerFactory: new () => Worker;
  export default WorkerFactory;
}
