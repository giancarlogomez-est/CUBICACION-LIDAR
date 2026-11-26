/* Copia este archivo como config.local.js para fijar los valores por defecto de tu organización.
   Todo se puede cambiar después en la pestaña "Configuración" de la app. */
window.CUBICACION_CONFIG = {
  org: "Nombre de la organización",
  proyecto: "Proyecto / contrato",
  vigMeses: 12,   // vigencia de una cubicación (0 = sin vencimiento)
  vigAviso: 30,   // días antes para avisar "por vencer"
  tolFlex: 3,     // tolerancia LiDAR vs. flexómetro (%)
  tolPrev: 2,     // tolerancia vs. cubicación anterior de la misma placa (%)
};
