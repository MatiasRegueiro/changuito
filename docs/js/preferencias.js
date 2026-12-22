// Preferencias de este dispositivo (tema, filtro, sesión...). Si el navegador no
// permite guardarlas, la app funciona igual.

const PREFIJO = "changuito:";

export function leerPreferencia(clave, predeterminado) {
  try {
    const valor = localStorage.getItem(PREFIJO + clave);
    return valor === null ? predeterminado : JSON.parse(valor);
  } catch {
    return predeterminado;
  }
}

export function guardarPreferencia(clave, valor) {
  try {
    if (valor === undefined) localStorage.removeItem(PREFIJO + clave);
    else localStorage.setItem(PREFIJO + clave, JSON.stringify(valor));
  } catch {
    // Sin almacenamiento disponible: no pasa nada.
  }
}

/** Borra todas las preferencias cuya clave empieza con `prefijo` (por ejemplo, las copias de las listas). */
export function borrarPreferencias(prefijo) {
  try {
    const claves = [];
    for (let indice = 0; indice < localStorage.length; indice += 1) {
      const clave = localStorage.key(indice);
      if (clave?.startsWith(PREFIJO + prefijo)) claves.push(clave);
    }
    for (const clave of claves) localStorage.removeItem(clave);
  } catch {
    // Sin almacenamiento disponible: no hay nada que borrar.
  }
}
