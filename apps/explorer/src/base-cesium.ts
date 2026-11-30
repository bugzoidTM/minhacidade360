// Precisa rodar ANTES de qualquer módulo do Cesium pedir um arquivo (por isso é o primeiro import de main.ts).
(globalThis as { CESIUM_BASE_URL?: string }).CESIUM_BASE_URL = `${import.meta.env.BASE_URL}cesium/`;
