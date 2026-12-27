/** Server only. Read at request time, so one image works in any environment. */
export const apiUrl = () => (process.env.API_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
