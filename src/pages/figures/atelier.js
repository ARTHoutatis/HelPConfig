/* ============================================================
   HelPConfig - Moteur 3D et liste des scènes de la documentation.
   Chargé par doc-figures.js seulement quand un schéma 3D est utile.
   ============================================================ */

import { SCENES, makeFigureState, chargerScene, modeDeDepart } from './engine.js';
import rig from './scenes/rig.js';
import cpu from './scenes/cpu.js';
import ram from './scenes/ram.js';
import motherboard from './scenes/motherboard.js';
import gpu from './scenes/gpu.js';
import psu from './scenes/psu.js';
import airflow from './scenes/airflow.js';
import ssd from './scenes/ssd.js';

Object.assign(SCENES, {
    rig: rig.meta,
    cpu: cpu.meta,
    ram: ram.meta,
    motherboard: motherboard.meta,
    gpu: gpu.meta,
    psu: psu.meta,
    airflow: airflow.meta,
    ssd: ssd.meta
});

export { SCENES, makeFigureState, chargerScene, modeDeDepart };
