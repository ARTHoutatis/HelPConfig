/* Pièce visible à chaque endroit des images d'arrêt de la visite (visite-pc.js).
   Fichier écrit par scripts/rendu-3d/visite.py : 32 x 32 cases par arrêt, une lettre par case, « b12 » = douze fois b. */
export const CASES = 32, PAS = 8;
export const GRILLES = [
    '.112b11.12b22.8b24..e.5b5.3b3m3b10..e.5b5m6rmmb8.b..e.5b.bv7rrmmb8.b..e.5b3v7rrmmb8.b..e.5b3v7rrm.b10..e.5b3v7rrm..b9..e.5b3v7rrm..b9..e.5b3v5ssrrmmb10..e.5bbg14b8.ee.5bbg5.g8b8.ee.5b4.gg.g8b8.ee.5b4.bmm..m4b10.ee.5b6m3.m4b10.ee.5b9m5b10.ee.6b9.b13.ee.6b9.b13.ee.6a3b6.b13.9a5b18.10a4b18.10bbaab17.12b20.15b17.18b13.21b10.25b5.40',
    '.43b8.23b15.16b16.5ee.8b..b14.5ee.7b18.5ee.7b18.4e3.7b8rb9.4e3.7bv3b5mb8.4e3.7bv3b6mb7.4e3.7bv3b14.4e3.7bv3b14.4e3.7bbvvb7.b6.4e3.7b3.b14.4e3.7bbg.b14.4e3.7bb.gb4gb9.4e3.7b9gb8.4e3.7b3.b14.4e3.7b3.b6mb7.4e3.7b18.4e3.7b18.4e3.7b18.4e3.7bab16.4e3.7bab16.4e3.7b18.15b17.16b16.16b16.17b14.19b12.20b7.46',
    '.10b22.9b23.9b23.9b5.4b7mb6.9b5v3mvm7b6.9b5v6mrrm3b6.9b5v6mrrm3b6.9b5v6mrrm3b6.9b5v6mrrmm..b5.9b5v6mrrmm..b5.9b4mv6mrrmm.b6.9b4mv6srrm3b6.9b5m3s4m5b3.bb.9bb.3m12b6.5g6.3m12b6.4g25b3.4g25b3.5g24b3.5g24b3.5g24b3.6g23b3.6g23b3.6g23b3.8g21b3.9ba4g15b3.9ba9bbg8b3.10a9b13.10b5a3b14.11b21.16b16.21b11.27b5',
    'b42.6b15mb8.6b6m12b7mm.3m8bm10bb.b5m4.m20.b6m25.bb.vvbmvvr9m13v10r9m13v10r9m13v10r9m13v10r8m14v10r8m14v10r8m14v10r8m14v10r8m14v10r8m9.3mmv11r7m8.6v11r7m8.6v11r7m8.6v11r7m8.6v11r7sm7.6v11r7ssm5.7v11r7ssm6.6v11r7m7.7v11r7ggm5.7v8g3r7g4m5.5gv3g7r6g7m7bg12r3g11m5bbg27m3b3g28mb4g29bb..g..g25',
    'm95rm31rm31rm31rm31rm31rm31rm31rm31rm31rm13p3m15rm13p6m12rm13p6m12rm13p6m11rrm13p6m11rrm13p6m11rrm13p6m11rrm30rrm30rrm30rrm30rrm30rrm30rrm9s6m15rrm9s14m7rrm9s17m3r3m9s18mmr3mmg5m4s16mmr3g13m4s10mmr3g19m5ssm3r3',
    'b142..b27.7b8m6b11mm.3m8bm7b11m21b4.b.b4mvmmv6m4r4m3b7.v15mmr4m3b7v16mmr4m3b7v16mrrmrrm3b8v15mrrmrrm3b8v15mrrmrm4b8v15mrrmrm4b8v15mrrmrm4b8v15mr4m4b8v15mr4m4b8v15mr4m4b8v15mr4m4b8v15sr4m4b7.v15sr4m4b7gv14msr4m4b5g3v12g6rm5b4g5v10g13b5g11vg15b5g27b5g27b5g27b6.bg11.3g10b10.g8.3g10b6.bb.b3mg4.4g10',
    'b39.4b28m..b8m10b6.b4mm.m8bm9b7.b3m13rrm6b11m13rrm6b11m13rrm6b11m12r3m6b11m12rmrm6b11m6p3m3rmrm5b12m6p3m3rmrm4.b.b10m6p3m3rmrm4.4b9m12rmrm4.4b7m14rmrm4.3b8m14rmrm4.3b8m6s8rmrm5b12m4s8rmrm5b7.b4m20b8.3bm20b6.5bm20b6.5bm20b6.3b.bm20b8.b3m20b12m20b12m20b9.bbm20b12m20b12m11bm8b22m10b101',
    'm11p8m24p8m24p8m13s26m6s27m5s28m4s28m4s28m5s27m5s27m6s26m21s10m78sm21rm9s11m11rm9s17m5rmbm7s16m6rm9s17m5rm14s12bm4rm21s5bm4rm31rm30rrm31rm30rrm32bm31bm31bm31bm31bm31bm31',
    '.6b6.bg12m6.6b10ggm14.6b7.bbm16.6b10m16.6b7.bbm16.6b10m16.7b6.bbm16.7b9m16.7b9mbm14.7b25.7b25.7b25.7ba18b6.7ba18b6.7ba18b6.7ba18b6.7b.a17b6.7b.a17b6.7b.a17b6.7b.a17b6.7b5a13b7.7b14a3b8.9b23.11b21.16b16.22b10.29b3.160',
    '.154e5.3e29.3e29.3e29.3e29.3e29.4e28.3e29.3e29.3e28.4e28.4e28.4e28.4e28.4e28.4e28.4e28.17ee.30ee.30ee.26e10.21e12.20e12.74c18.6c.7c18.5c4.5c18.5c4.5',
    'b.4e27b.4e27b.4e27bb.3e27bb.15ee.3e10bb.15ee.13bb.15ee.13bb.11e10.9bb.11e11.8b.12e11.108c16.5c.9c18.3c4.7c18.3c4.7c18.4c4.5c19.4c4.451'
].map(g => g.replace(/(\D)(\d+)/g, (_, l, n) => l.repeat(n)));
