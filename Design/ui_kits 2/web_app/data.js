/* AntennaLab — data + physics engine (JS port of the Python engine).
   Real analytical formulas so the kit computes live. Exposed on window. */
(function () {
  const C = 299792458; // speed of light, m/s (exact)

  const MATERIALS = [
    { id:'fr4',     name:'FR-4 (Standard)',        mfr:'Generic',          er:4.4,    tan_d:0.02,   max:3.0  },
    { id:'rt5880',  name:'Rogers RT/duroid 5880',  mfr:'Rogers',           er:2.2,    tan_d:0.0009, max:40.0 },
    { id:'ro4350b', name:'Rogers RO4350B',         mfr:'Rogers',           er:3.48,   tan_d:0.0037, max:20.0 },
    { id:'ro3003',  name:'Rogers RO3003',          mfr:'Rogers',           er:3.0,    tan_d:0.001,  max:30.0 },
    { id:'rf35',    name:'Taconic RF-35',          mfr:'Taconic',          er:3.5,    tan_d:0.0019, max:20.0 },
    { id:'tly5',    name:'Taconic TLY-5',          mfr:'Taconic',          er:2.2,    tan_d:0.0009, max:30.0 },
    { id:'isoclad', name:'Arlon IsoClad 917',      mfr:'Arlon',            er:2.33,   tan_d:0.0013, max:20.0 },
    { id:'alumina', name:'Alumina (Al₂O₃)',        mfr:'Generic ceramic',  er:9.8,    tan_d:0.0001, max:30.0 },
    { id:'air',     name:'Air',                    mfr:'Reference',        er:1.0006, tan_d:0.0,    max:100  },
  ];

  const BANDS = [
    { id:'nfc',    name:'NFC / RFID HF',  mhz:13.56  },
    { id:'lora433',name:'LoRa 433 (Asia)',mhz:433    },
    { id:'lora868',name:'LoRa 868 (EU)',  mhz:868    },
    { id:'ism915', name:'ISM 915 (US)',   mhz:915    },
    { id:'gsm900', name:'GSM 900',        mhz:900    },
    { id:'gpsl1',  name:'GPS L1',         mhz:1575.42},
    { id:'wifi24', name:'Wi-Fi 2.4 GHz',  mhz:2450   },
    { id:'ble',    name:'BLE',            mhz:2450   },
    { id:'n78',    name:'5G n78',         mhz:3500   },
    { id:'wifi5',  name:'Wi-Fi 5 GHz',    mhz:5500   },
    { id:'wifi58', name:'Wi-Fi 5.8 GHz',  mhz:5800   },
    { id:'wifi6e', name:'Wi-Fi 6E',       mhz:6500   },
  ];

  const round = (v, n = 3) => {
    if (!isFinite(v)) return 0;
    const p = Math.pow(10, n);
    return Math.round(v * p) / p;
  };

  // ---- Polar pattern synthesis (visual, plausible shapes) ----------------
  function lobe(shape) {
    const angles = [], level = [];
    for (let a = 0; a <= 360; a += 5) {
      const r = (a * Math.PI) / 180;
      let g;
      if (shape === 'broadside') {            // patch / horn — front lobe
        g = Math.max(Math.cos(r), 0) ** 1.4;
        g = Math.max(g, 0.02) + (Math.abs(a - 180) < 40 ? 0.04 : 0);
      } else if (shape === 'dipole') {        // figure-eight (E-plane)
        const s = Math.sin(r);
        g = Math.abs(s) < 1e-3 ? 1e-3 : Math.abs(Math.cos((Math.PI / 2) * Math.cos(r)) / s);
      } else if (shape === 'endfire') {       // yagi — forward beam
        g = Math.max(Math.cos(r / 2), 0) ** 6 + 0.015;
      } else {                                 // omni
        g = 0.7;
      }
      angles.push(a);
      level.push(round(20 * Math.log10(Math.max(g, 1e-3)), 2));
    }
    return { angles_deg: angles, level_db: level };
  }

  // ---- Microstrip patch (Balanis transmission-line model) ----------------
  function patch(f, er, hmm, z0 = 50) {
    const h = hmm / 1000;
    const W = (C / (2 * f)) * Math.sqrt(2 / (er + 1));
    const eps = (er + 1) / 2 + ((er - 1) / 2) * Math.pow(1 + 12 * h / W, -0.5);
    const dL = 0.412 * h * ((eps + 0.3) * (W / h + 0.264)) / ((eps - 0.258) * (W / h + 0.8));
    const L = C / (2 * f * Math.sqrt(eps)) - 2 * dL;
    const lam0 = C / f;
    const wl = W / lam0;
    const G1 = wl < 1 ? (1 / 90) * wl * wl : (1 / 120) * wl;
    const rEdge = 1 / (2 * G1);
    const y0 = z0 < rEdge ? (L / Math.PI) * Math.acos(Math.sqrt(z0 / rEdge)) : 0;
    // feed line width (Wheeler/Hammerstad, wide-strip branch)
    const B = (377 * Math.PI) / (2 * z0 * Math.sqrt(er));
    let wh = (2 / Math.PI) * (B - 1 - Math.log(2 * B - 1) + ((er - 1) / (2 * er)) * (Math.log(B - 1) + 0.39 - 0.61 / er));
    if (wh < 2) {
      const A = (z0 / 60) * Math.sqrt((er + 1) / 2) + ((er - 1) / (er + 1)) * (0.23 + 0.11 / er);
      wh = (8 * Math.exp(A)) / (Math.exp(2 * A) - 2);
    }
    const feedW = wh * h;
    const gw = W + 6 * h, gl = L + 6 * h;
    return { W, L, eps, dL, rEdge, y0, feedW, gw, gl, lam0 };
  }

  function patchS11(f, er, hmm, z0 = 50) {
    const p = patch(f, er, hmm, z0);
    const fbw = Math.max(3.77 * ((er - 1) / (er * er)) * (p.W / p.L) * (hmm / 1000 / p.lam0), 1e-4);
    const q = 1 / fbw;
    const r0 = z0 * 0.985;
    const freqs = [], s11 = [];
    const n = 161;
    for (let i = 0; i < n; i++) {
      const fr = f * (1 - 3 * fbw) + (i / (n - 1)) * (6 * fbw) * f;
      const x = q * (fr / f - f / fr);
      const re = r0 / (1 + x * x), im = (-r0 * x) / (1 + x * x);
      const num = Math.hypot(re - z0, im), den = Math.hypot(re + z0, im);
      freqs.push(round(fr / 1e9, 5));
      s11.push(round(20 * Math.log10(Math.max(num / den, 1e-4)), 2));
    }
    return { freqs_ghz: freqs, s11_db: s11, f0_ghz: round(f / 1e9, 5),
             matched_inset_mm: round(p.y0 * 1000, 3), bandwidth_mhz: round(fbw * f / 1e6, 2),
             fractional_bw_pct: round(fbw * 100, 3) };
  }

  function patchWarn(f, er, hmm, tan_d, max) {
    const w = [], fg = f / 1e9, lam0 = C / f, h = hmm / 1000;
    if (max && fg > max) w.push({ severity:'WARNING', message:`Substrate used at ${fg.toFixed(2)} GHz, above its recommended ${max} GHz limit — expect higher loss.` });
    if (h / lam0 > 0.05) w.push({ severity:'CRITICAL', message:`Substrate is electrically thick (h ≈ ${(h/lam0).toFixed(3)}λ₀) — strong surface-wave excitation likely.` });
    if (er >= 9) w.push({ severity:'INFO', message:'High εr narrows impedance bandwidth and tightens fabrication tolerance.' });
    if (tan_d >= 0.01) w.push({ severity:'WARNING', message:`Loss tangent tanδ ${tan_d} is high — dielectric loss reduces radiation efficiency.` });
    return w;
  }

  // ---- Antenna registry --------------------------------------------------
  const ANTENNAS = [
    {
      name:'wavelength', label:'Wavelength', icon:'ruler',
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:2.4,unit:'GHz'},
               {key:'vf',label:'Velocity factor',type:'number',default:1.0,unit:''} ],
      calc(i){ const lam=C/i.frequency*i.vf; return { outputs:[
        o('lam','Wavelength λ',lam*1000,'mm'), o('half','Half-wave λ/2',lam*500,'mm'), o('quarter','Quarter-wave λ/4',lam*250,'mm') ] }; }
    },
    {
      name:'dipole', label:'Half-wave dipole', icon:'antenna',
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:2.4,unit:'GHz'},
               {key:'k',label:'Shortening factor',type:'number',default:0.95,unit:''} ],
      calc(i){ const lam=C/i.frequency, tot=0.5*lam*i.k; return { outputs:[
        o('len','Total length',tot*1000,'mm'), o('arm','Arm length',tot*500,'mm'), o('lam','Wavelength λ',lam*1000,'mm') ],
        pattern:{ plane:'E-plane (elevation cut)', ...lobe('dipole') } }; }
    },
    {
      name:'monopole', label:'Quarter-wave monopole', icon:'antenna',
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:900,unit:'MHz'},
               {key:'k',label:'Shortening factor',type:'number',default:0.95,unit:''} ],
      calc(i){ const lam=C/i.frequency, len=0.25*lam*i.k; return { outputs:[
        o('len','Element length',len*1000,'mm'), o('gnd','Min. ground radius',0.25*lam*1000,'mm'), o('lam','Wavelength λ',lam*1000,'mm') ],
        pattern:{ plane:'E-plane (above ground plane)', ...lobe('dipole') } }; }
    },
    {
      name:'microstrip_patch', label:'Microstrip patch', icon:'radio-tower', flagship:true,
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:2.4,unit:'GHz'},
               {key:'material',label:'Substrate',type:'material'},
               {key:'er',label:'Dielectric constant εr',type:'number',default:4.4,unit:''},
               {key:'h',label:'Substrate height h',type:'number',default:1.6,unit:'mm'},
               {key:'z0',label:'Target feed impedance',type:'number',default:50,unit:'Ω'} ],
      calc(i){ const p=patch(i.frequency,i.er,i.h,i.z0); return { outputs:[
        o('W','Patch width W',p.W*1000,'mm'), o('L','Patch length L',p.L*1000,'mm'),
        o('eps','Effective εeff',p.eps,''), o('dL','Length extension ΔL',p.dL*1000,'mm'),
        o('rin','Edge resistance R_in(0)',p.rEdge,'Ω'), o('y0','Inset-feed depth y₀',p.y0*1000,'mm'),
        o('fw',`${i.z0} Ω feed-line width`,p.feedW*1000,'mm'),
        o('gw','Ground width',p.gw*1000,'mm'), o('gl','Ground length',p.gl*1000,'mm') ],
        warnings: patchWarn(i.frequency,i.er,i.h,i.tan_d,i.max),
        geometry:{ W:p.W*1000, L:p.L*1000, gw:p.gw*1000, gl:p.gl*1000, y0:p.y0*1000, feed_w:p.feedW*1000 },
        pattern:{ plane:'E-plane (broadside)', ...lobe('broadside') },
        response: patchS11(i.frequency,i.er,i.h,i.z0) }; }
    },
    {
      name:'yagi_uda', label:'Yagi-Uda array', icon:'git-fork',
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:2.4,unit:'GHz'},
               {key:'nd',label:'Number of directors',type:'number',default:3,unit:''},
               {key:'rs',label:'Reflector spacing',type:'number',default:0.15,unit:'λ'},
               {key:'ds',label:'Director spacing',type:'number',default:0.25,unit:'λ'} ],
      calc(i){ const lam=C/i.frequency, boom=i.rs+i.nd*i.ds, n=2+i.nd, gain=boom>0?10*Math.log10(8*boom):0; return { outputs:[
        o('lam','Wavelength λ',lam*1000,'mm'), o('refl','Reflector length',0.495*lam*1000,'mm'),
        o('drv','Driven element',0.473*lam*1000,'mm'), o('dir','Director length',0.44*lam*1000,'mm'),
        o('boom','Boom length',boom*lam*1000,'mm'), o('n','Total elements',n,''), o('gain','Estimated gain',gain,'dBi') ],
        warnings:[{severity:'INFO',message:'Yagi-Uda is empirical: design-rule starting values. Refine with NBS TN 688 tables or a MoM solver (4nec2).'}],
        pattern:{ plane:'E-plane (forward beam)', ...lobe('endfire') } }; }
    },
    {
      name:'helical', label:'Helical (axial)', icon:'tornado',
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:2.4,unit:'GHz'},
               {key:'turns',label:'Number of turns',type:'number',default:8,unit:''} ],
      calc(i){ const lam=C/i.frequency, Ci=lam, S=0.25*lam, gain=10*Math.log10(15*i.turns*(S/lam)*Math.pow(Ci/lam,2)); return { outputs:[
        o('lam','Wavelength λ',lam*1000,'mm'), o('circ','Circumference C',Ci*1000,'mm'),
        o('diam','Diameter D',Ci/Math.PI*1000,'mm'), o('pitch','Turn spacing S',S*1000,'mm'),
        o('axial','Axial length',i.turns*S*1000,'mm'), o('gain','Estimated gain',gain,'dBi') ],
        warnings:[{severity:'INFO',message:'Axial-mode design rules (C ≈ λ, S ≈ λ/4). Gain estimate is approximate.'}],
        pattern:{ plane:'Endfire (circular pol.)', ...lobe('endfire') } }; }
    },
    {
      name:'horn', label:'Pyramidal horn', icon:'megaphone',
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:10,unit:'GHz'},
               {key:'gain',label:'Target gain',type:'number',default:18,unit:'dBi'} ],
      calc(i){ const lam=C/i.frequency, g=Math.pow(10,i.gain/10), ap=g*lam*lam/(4*Math.PI*0.51), a=Math.sqrt(ap*1.5), b=ap/a; return { outputs:[
        o('lam','Wavelength λ',lam*1000,'mm'), o('a','Aperture width a',a*1000,'mm'),
        o('b','Aperture height b',b*1000,'mm'), o('area','Aperture area',ap*1e6,'mm²'), o('gain','Target gain',i.gain,'dBi') ],
        warnings:[{severity:'INFO',message:'Aperture from gain assuming 51% aperture efficiency. Flare length sets phase error — verify with a horn synthesis tool.'}],
        pattern:{ plane:'E-plane (broadside)', ...lobe('broadside') } }; }
    },
    {
      name:'array', label:'Linear array', icon:'grip',
      schema:[ {key:'frequency',label:'Frequency',type:'frequency',default:2.4,unit:'GHz'},
               {key:'n',label:'Number of elements',type:'number',default:4,unit:''},
               {key:'d',label:'Element spacing',type:'number',default:0.5,unit:'λ'} ],
      calc(i){ const lam=C/i.frequency, span=(i.n-1)*i.d*lam, gain=10*Math.log10(i.n)+2.15; return { outputs:[
        o('lam','Wavelength λ',lam*1000,'mm'), o('spacing','Element spacing',i.d*lam*1000,'mm'),
        o('span','Array span',span*1000,'mm'), o('hpbw','Approx. HPBW',Math.max(102/(i.n*i.d),2),'°'), o('gain','Array gain (≈)',gain,'dBi') ],
        warnings: i.d>0.5?[{severity:'WARNING',message:`Spacing ${i.d}λ > 0.5λ — grating lobes may appear off broadside.`}]:[{severity:'INFO',message:'Uniform broadside array; gain ≈ 10·log₁₀(N) over a single element.'}],
        pattern:{ plane:'Broadside (array factor)', ...lobe('broadside') } }; }
    },
  ];

  function o(key, label, value, unit) { return { key, label, value, unit }; }

  window.AL = { C, MATERIALS, BANDS, ANTENNAS, round };
})();
