/** Un localStorage en memoria (`valores` es el Map con lo guardado). */
export function almacenamiento(inicial = {}) {
  const valores = new Map(Object.entries(inicial));
  return {
    valores,
    get length() {
      return valores.size;
    },
    key: (indice) => [...valores.keys()][indice] ?? null,
    getItem: (clave) => valores.get(clave) ?? null,
    setItem: (clave, valor) => valores.set(clave, String(valor)),
    removeItem: (clave) => valores.delete(clave),
  };
}
