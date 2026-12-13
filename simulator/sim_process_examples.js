/* PLC-CORE-MDE — modelos físicos de ejemplo del simulador (E9.5). GENERADO por tools/build_integral_examples.js — no editar a mano. SOLO simulador web. */
window.SimProcessExamples = {
 "tanque": {
  "kind": "plc-core-mde.sim.model",
  "version": 1,
  "name": "Tanque con bomba de llenado",
  "description": "Un tanque se llena con la bomba (Y1) y se vacía por consumo. Sensores: nivel bajo (X1), nivel alto (X2) y analógico de nivel (AI0 = 0…100 % → 0…4095).",
  "params": {
   "caudal": 6,
   "consumo": 2
  },
  "inputs": {
   "bomba": "Y1"
  },
  "states": [
   {
    "id": "nivel",
    "init": 50,
    "min": 0,
    "max": 100,
    "unit": "%"
   }
  ],
  "elements": [
   {
    "type": "integrator",
    "state": "nivel",
    "rate": "bomba * caudal - consumo"
   }
  ],
  "sensors": [
   {
    "id": "bajo",
    "to": "X1",
    "expr": "nivel <= 20"
   },
   {
    "id": "alto",
    "to": "X2",
    "expr": "nivel >= 80"
   },
   {
    "id": "nivelAdc",
    "to": "AI0",
    "expr": "nivel * 40.95"
   }
  ],
  "faults": [
   {
    "id": "fuga",
    "label": "Fuga: el consumo iguala al caudal de la bomba",
    "kind": "param",
    "param": "consumo",
    "value": 6
   },
   {
    "id": "altoTrabado",
    "label": "Sensor de nivel alto trabado en «no alcanzado»",
    "kind": "stuck",
    "target": "alto",
    "value": 0
   },
   {
    "id": "adcTrabado",
    "label": "Analógico de nivel trabado en 50 %",
    "kind": "stuck",
    "target": "nivelAdc",
    "value": 2048
   }
  ]
 },
 "porton": {
  "kind": "plc-core-mde.sim.model",
  "version": 1,
  "name": "Portón corredizo",
  "description": "La hoja se mueve entre 0 % (cerrado) y 100 % (abierto) en tViaje segundos de simulación (parámetro DIDÁCTICO, no una característica de un portón real). Y1 abre, Y2 cierra. Los finales de carrera X1 (abierto) y X2 (cerrado) los genera el modelo al llegar a los extremos. La posición es una variable del modelo (MV:0, solo simulador).",
  "params": {
   "tViaje": 12,
   "libre": 1
  },
  "inputs": {
   "abrir": "Y1",
   "cerrar": "Y2"
  },
  "states": [
   {
    "id": "pos",
    "init": 0,
    "min": 0,
    "max": 100,
    "unit": "%"
   }
  ],
  "elements": [
   {
    "type": "integrator",
    "state": "pos",
    "rate": "(abrir - cerrar) * libre * 100 / tViaje"
   }
  ],
  "sensors": [
   {
    "id": "fca",
    "to": "X1",
    "expr": "pos >= 100"
   },
   {
    "id": "fcc",
    "to": "X2",
    "expr": "pos <= 0"
   }
  ],
  "publish": [
   {
    "state": "pos",
    "label": "Posición simulada de la hoja",
    "unit": "%"
   }
  ],
  "faults": [
   {
    "id": "atasco",
    "label": "Portón atascado: el motor gira pero la hoja no se mueve",
    "kind": "param",
    "param": "libre",
    "value": 0
   },
   {
    "id": "fcaTrabado",
    "label": "Final de carrera «abierto» roto (nunca da señal)",
    "kind": "stuck",
    "target": "fca",
    "value": 0
   },
   {
    "id": "fccTrabado",
    "label": "Final de carrera «cerrado» pegado (siempre da señal)",
    "kind": "stuck",
    "target": "fcc",
    "value": 1
   }
  ]
 },
 "cinta": {
  "kind": "plc-core-mde.sim.model",
  "version": 1,
  "name": "Cinta transportadora",
  "description": "El motor (Y1) acelera la cinta y la calienta con la carga. El relé térmico (X2) actúa a 70 °C y rearma a 50 °C. AI0 = velocidad (0…100 % → 0…4095). El pulsador de emergencia (X1) es manual.",
  "params": {
   "vnom": 100,
   "calor": 35
  },
  "inputs": {
   "motor": "Y1"
  },
  "states": [
   {
    "id": "vel",
    "init": 0,
    "min": 0,
    "max": 100,
    "unit": "%"
   },
   {
    "id": "temp",
    "init": 25,
    "min": 0,
    "max": 200,
    "unit": "°C"
   },
   {
    "id": "term",
    "init": 0,
    "min": 0,
    "max": 1
   }
  ],
  "elements": [
   {
    "type": "lag",
    "state": "vel",
    "target": "motor * vnom",
    "tau": 1.2
   },
   {
    "type": "lag",
    "state": "temp",
    "target": "25 + motor * calor",
    "tau": 8
   },
   {
    "type": "hysteresis",
    "state": "term",
    "source": "temp",
    "on": 70,
    "off": 50
   }
  ],
  "sensors": [
   {
    "id": "termico",
    "to": "X2",
    "expr": "term"
   },
   {
    "id": "velAdc",
    "to": "AI0",
    "expr": "vel * 40.95"
   }
  ],
  "faults": [
   {
    "id": "sobrecarga",
    "label": "Sobrecarga mecánica: el motor se calienta de más",
    "kind": "param",
    "param": "calor",
    "value": 80
   },
   {
    "id": "patina",
    "label": "La cinta patina: no alcanza la velocidad",
    "kind": "param",
    "param": "vnom",
    "value": 20
   },
   {
    "id": "velTrabada",
    "label": "Sensor de velocidad trabado en 0",
    "kind": "stuck",
    "target": "velAdc",
    "value": 0
   }
  ]
 },
 "semaforo": {
  "kind": "plc-core-mde.sim.model",
  "version": 1,
  "name": "Cruce con semáforo",
  "description": "Los vehículos llegan al cruce y solo avanzan con la luz verde (Y3). X1 detecta presencia; AI0 = largo de la cola (0…30 vehículos → 0…4095). El pulsador de peatón (X2) es manual.",
  "params": {
   "llegada": 0.5,
   "salida": 3
  },
  "inputs": {
   "verde": "Y3"
  },
  "states": [
   {
    "id": "cola",
    "init": 0,
    "min": 0,
    "max": 30,
    "unit": "veh"
   }
  ],
  "elements": [
   {
    "type": "integrator",
    "state": "cola",
    "rate": "llegada - verde * salida"
   }
  ],
  "sensors": [
   {
    "id": "presencia",
    "to": "X1",
    "expr": "cola >= 1"
   },
   {
    "id": "colaAdc",
    "to": "AI0",
    "expr": "cola * 136.5"
   }
  ],
  "faults": [
   {
    "id": "pico",
    "label": "Hora pico: llegan 5 veces más vehículos",
    "kind": "param",
    "param": "llegada",
    "value": 2.5
   },
   {
    "id": "detSordo",
    "label": "Detector de presencia sin señal",
    "kind": "stuck",
    "target": "presencia",
    "value": 0
   }
  ]
 },
 "maquina": {
  "kind": "plc-core-mde.sim.model",
  "version": 1,
  "name": "Horno con termostato",
  "description": "Máquina personalizada: un horno con resistencia (Y1), constante de tiempo de 20 s y sensor analógico (AI0 = 0…250 °C → 0…4095). El PLC regula entre 110 y 128 °C.",
  "params": {
   "potencia": 180,
   "tau": 20
  },
  "inputs": {
   "calefactor": "Y1"
  },
  "states": [
   {
    "id": "temp",
    "init": 25,
    "min": 0,
    "max": 400,
    "unit": "°C"
   }
  ],
  "elements": [
   {
    "type": "lag",
    "state": "temp",
    "target": "25 + calefactor * potencia",
    "tau": "tau"
   }
  ],
  "sensors": [
   {
    "id": "sondaAdc",
    "to": "AI0",
    "expr": "temp * 16.38"
   }
  ],
  "faults": [
   {
    "id": "sondaTrabada",
    "label": "Sonda de temperatura trabada en 0 (el PLC cree que el horno está frío)",
    "kind": "stuck",
    "target": "sondaAdc",
    "value": 0
   },
   {
    "id": "resistenciaDebil",
    "label": "Resistencia degradada: solo entrega un tercio de la potencia",
    "kind": "param",
    "param": "potencia",
    "value": 60
   },
   {
    "id": "sondaDesvio",
    "label": "Sonda con desvío de +300 cuentas",
    "kind": "offset",
    "target": "sondaAdc",
    "value": 300
   }
  ]
 },
 "motor": {
  "kind": "plc-core-mde.sim.model",
  "version": 1,
  "name": "Motor con velocidad proporcional (PWM)",
  "description": "Modelo DIDÁCTICO de un motor de CC con etapa de potencia externa: PWM1 (Y1) fija la velocidad objetivo y Y2 habilita el puente. La velocidad es una VARIABLE DE MODELO (MV:0, solo simulador): el modelo NO escribe ninguna entrada, AI0 queda como consigna MANUAL (potenciómetro). Aceleración y desaceleración de primer orden (tauUp/tauDown, en segundos de simulación).",
  "params": {
   "vmax": 100,
   "tauUp": 2.5,
   "tauDown": 4
  },
  "inputs": {
   "pwm": "PWM1",
   "hab": "Y2"
  },
  "states": [
   {
    "id": "vel",
    "init": 0,
    "min": 0,
    "max": 100,
    "unit": "%"
   }
  ],
  "elements": [
   {
    "type": "lag",
    "state": "vel",
    "target": "hab * pwm * vmax",
    "tau": "(hab * pwm * vmax > vel) ? tauUp : tauDown"
   }
  ],
  "sensors": [],
  "publish": [
   {
    "state": "vel",
    "label": "Velocidad simulada del motor",
    "unit": "%"
   }
  ],
  "faults": [
   {
    "id": "topeMecanico",
    "label": "Carga excesiva: la velocidad máxima baja al 50 %",
    "kind": "param",
    "param": "vmax",
    "value": 50
   }
  ]
 }
};
