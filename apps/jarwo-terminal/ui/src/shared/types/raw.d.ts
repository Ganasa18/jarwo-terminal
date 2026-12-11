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

// Vite's `?url` imports: the file's address.
declare module "*?url" {
  const url: string;
  export default url;
}
