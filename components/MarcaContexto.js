'use client';

import { createContext, useContext } from 'react';
import { MARCAS, MARCA_POR_DEFECTO } from '@/lib/marca';

// La marca (TaOK! o TaListo!) la decide el servidor según el dominio y llega acá desde el layout,
// así la página sale ya con el nombre correcto, sin parpadeos.
const Contexto = createContext(MARCA_POR_DEFECTO);

export function MarcaProvider({ id, children }) {
  return <Contexto.Provider value={MARCAS[id] || MARCA_POR_DEFECTO}>{children}</Contexto.Provider>;
}

/** Marca del dominio actual: { nombre, resto, archivo, dominio, sitio } */
export function useMarca() {
  return useContext(Contexto);
}
