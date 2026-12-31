// Coupure passagère : trois essais avant d'abandonner
export async function again<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) try { return await f(); } catch (e) { if (i === 3) throw e; await new Promise((ok) => setTimeout(ok, 1500 * i)); }
}
