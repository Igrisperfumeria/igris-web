/* =========================================================================
   SINCRONIZACIÓN EN VIVO CON GOOGLE SHEETS — IGRIS PERFUMERÍA
   Lee automáticamente la planilla publicada en CSV cada vez que se abre la web,
   aplicando precios vigentes, 3 cuotas y stock sin volver a tocar GitHub.
   ========================================================================= */
(function() {
  const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSMJZen2ZJIXFKslPSF7IJ56EgQZ2YNpOA2Lw0_btKJAni2KsC21HTbVg-AsPA1LZ1X5vKPLVuLsO72/pub?gid=1538915935&single=true&output=csv";
  const cat = window.__CATALOGO;
  if (!cat) return;
  const MIN_DISCOUNT_PCT = 4;

  const BRAND_MAP = {
    "AFNAN": "Afnan",
    "AHMED AL MAGHRIBI": "Ahmed Al Maghribi",
    "AL HARAMAIN": "Al Haramain",
    "AL WATANIAH": "Al Wataniah",
    "ARABIYAT PRESTIGE": "Arabiyat Prestige",
    "ARMAF": "Armaf",
    "BHARARA": "Bharara",
    "DUMONT": "Dumont",
    "EMPER": "Emper",
    "FRENCH AVENUE": "French Avenue",
    "JO MILANO": "Jo Milano",
    "LATTAFA": "Lattafa",
    "MAISON ALHAMBRA": "Maison Alhambra",
    "MYKONOS": "Mykonos",
    "RASASI": "Rasasi",
    "RAYHAAN": "Rayhaan",
    "RIFFS": "Riffs"
  };

  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/\bx\s*\d+\s*ml\b/g, "")
      .replace(/\b\d+\s*ml\b/g, "")
      .replace(/\bcerrado\b/g, "")
      .replace(/\bclasico\b/g, "")
      .replace(/\bedp\b|\bedt\b/g, "")
      .replace(/\bhombre\b|\bmujer\b/g, "")
      .replace(/\bnegro\b|\bblanco\b/g, "")
      .replace(/\bcdn\b/g, "club de nuit")
      .replace(/\boddysey\b|\bodysey\b/g, "odyssey")
      .replace(/\bmandarine\b/g, "mandarin")
      .replace(/\bnigth\b/g, "night")
      .replace(/\bgost\b/g, "ghost")
      .replace(/\bsequioa\b/g, "sequoia")
      .replace(/\bcomsik\b/g, "cosmik")
      .replace(/\bprieciux\b|\bpreciux\b/g, "precieux")
      .replace(/\bbahara\b/g, "bharara")
      .replace(/\bmusaman\b/g, "musamam")
      .replace(/\bfakar\b/g, "fakhar")
      .replace(/\bmahir\b/g, "maahir")
      .replace(/\bqawa\b/g, "qahwa")
      .replace(/\bconfesion\b/g, "confession")
      .replace(/\b9\s*am\s*dive\b/g, "9am dive")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function parseArs(str) {
    const digits = String(str || "").replace(/[^0-9]/g, "");
    return digits ? parseInt(digits, 10) : 0;
  }

  function parseCSV(text) {
    const rows = [];
    let row = [], cell = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') { cell += '"'; i++; }
        else if (ch === '"') { inQuotes = false; }
        else { cell += ch; }
      } else {
        if (ch === '"') { inQuotes = true; }
        else if (ch === ',') { row.push(cell); cell = ""; }
        else if (ch === '\r' && next === '\n') { row.push(cell); rows.push(row); row = []; cell = ""; i++; }
        else if (ch === '\n' || ch === '\r') { row.push(cell); rows.push(row); row = []; cell = ""; }
        else { cell += ch; }
      }
    }
    if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
    return rows;
  }

  function applyUpdates(updatesMap) {
    Object.keys(updatesMap).forEach(brand => {
      const list = cat[brand];
      if (!Array.isArray(list)) return;
      const updList = updatesMap[brand];

      list.forEach(prod => {
        if (prod.ml === 30) return;
        const pNorm = norm(prod.name);
        let match = updList.find(u => norm(u.excelName) === pNorm);
        if (!match) {
          const bNorm = norm(brand);
          match = updList.find(u => norm(u.excelName).replace(bNorm, "").trim() === pNorm);
        }
        if (match) {
          if (match.price && match.price > 0) {
            const prevPrice = prod.price;
            prod.price = match.price;
            prod.priceCard = match.priceCard || (Math.round((match.price * 1.28) / 3) * 3);
            prod.cuota = match.cuota || Math.round(prod.priceCard / 3);

            // Determinar precio anterior de referencia (prioriza Col G de Sheets si da >= 4%, sino oldPrice previo o baja real >= 5%)
            let candidateOld = prod.oldPrice || 0;
            if (match.oldPriceRef && match.oldPriceRef > prod.price) {
              candidateOld = match.oldPriceRef;
            } else if (prevPrice && prod.price < prevPrice && !candidateOld) {
              candidateOld = prevPrice;
            }

            if (candidateOld > prod.price) {
              const pct = Math.round((1 - prod.price / candidateOld) * 100);
              if (pct >= MIN_DISCOUNT_PCT) {
                prod.oldPrice = candidateOld;
              } else {
                delete prod.oldPrice;
              }
            } else {
              delete prod.oldPrice;
            }
          }
          prod.sinStock = !!match.sinStock;
        }
      });
    });

    // Limpieza final: sacar etiqueta de oferta a cualquier producto con menos de 4% OFF
    Object.keys(cat).forEach(brand => {
      const list = cat[brand];
      if (!Array.isArray(list)) return;
      list.forEach(prod => {
        if (prod.oldPrice && prod.price) {
          const pct = Math.round((1 - prod.price / prod.oldPrice) * 100);
          if (pct < MIN_DISCOUNT_PCT) delete prod.oldPrice;
        }
      });
    });

    // 1b. Limpiar Summit si por error figuraba dentro de Lattafa
    if (Array.isArray(cat["Lattafa"])) {
      cat["Lattafa"] = cat["Lattafa"].filter(p => !norm(p.name).includes("summit"));
    }

    // 2. Asegurar Lattafa Bade'e Al Oud Sublime con sus datos enriquecidos y sincronizados con la hoja
    if (Array.isArray(cat["Lattafa"])) {
      const lattafa = cat["Lattafa"];
      const latUpd = updatesMap["Lattafa"] || [];

      const subRow = latUpd.find(u => norm(u.excelName).includes("sublime"));
      const subIdx = lattafa.findIndex(p => norm(p.name).includes("sublime"));
      const subPrice = (subRow && subRow.price > 0) ? subRow.price : 81000;
      const subCard = (subRow && subRow.priceCard > 0) ? subRow.priceCard : (Math.round((subPrice * 1.28) / 3) * 3);
      const subCuota = (subRow && subRow.cuota > 0) ? subRow.cuota : Math.round(subCard / 3);
      const subSinStock = subRow ? !!subRow.sinStock : false;

      const sublimeData = {
        name: "Bade'e Al Oud Sublime",
        price: subPrice,
        priceCard: subCard,
        cuota: subCuota,
        ml: 100,
        sinStock: subSinStock,
        img: "img/perfume-300.jpg",
        accords: ["afrutado", "dulce", "rosas", "amaderado", "fresco", "almizclado"],
        notes: {
          top: ["manzana", "lichi", "rosa"],
          heart: ["ciruela", "jazmín"],
          base: ["musgo", "vainilla", "pachulí"]
        },
        summary: "Aroma frutal jugoso y elegante de manzana roja, lichi y rosa sobre un fondo dulce de vainilla y musgo. Ideal para uso diario, salidas de tarde y primavera/verano."
      };
      if (subIdx >= 0) {
        lattafa[subIdx] = { ...lattafa[subIdx], ...sublimeData, img: lattafa[subIdx].img || sublimeData.img };
      } else {
        lattafa.push(sublimeData);
      }
    }

    // 3. Asegurar Maison Alhambra Summit en Maison Alhambra (buscando su fila en Maison Alhambra o Lattafa en Sheets)
    if (Array.isArray(cat["Maison Alhambra"])) {
      const maList = cat["Maison Alhambra"];
      const allUpd = [...(updatesMap["Maison Alhambra"] || []), ...(updatesMap["Lattafa"] || [])];
      const sumRow = allUpd.find(u => norm(u.excelName).includes("summit"));
      const sumIdx = maList.findIndex(p => norm(p.name).includes("summit"));
      const sumPrice = (sumRow && sumRow.price > 0) ? sumRow.price : 81000;
      const sumCard = (sumRow && sumRow.priceCard > 0) ? sumRow.priceCard : (Math.round((sumPrice * 1.28) / 3) * 3);
      const sumCuota = (sumRow && sumRow.cuota > 0) ? sumRow.cuota : Math.round(sumCard / 3);
      const sumSinStock = sumRow ? !!sumRow.sinStock : true;

      const summitData = {
        name: "Summit",
        price: sumPrice,
        priceCard: sumCard,
        cuota: sumCuota,
        ml: 100,
        sinStock: sumSinStock,
        img: "img/perfume-301.jpg",
        accords: ["amaderado", "cálido especiado", "avainillado", "ámbar", "aromático"],
        notes: {
          top: ["bergamota", "cardamomo", "pimienta rosa"],
          heart: ["lavanda", "cedro", "canela"],
          base: ["vainilla", "ámbar", "sándalo"]
        },
        summary: "Fragancia masculina especiada y amaderada con salida fresca de bergamota y cardamomo y secado cálido de vainilla y sándalo."
      };
      if (sumIdx >= 0) {
        maList[sumIdx] = { ...maList[sumIdx], ...summitData, img: maList[sumIdx].img || summitData.img };
      } else {
        maList.push(summitData);
      }
    }
  }

  // 1. Aplicar respaldo inmediato al cargar para evitar parpadeos
  const FALLBACK_UPDATES = {"Afnan": [{"excelName": "9 AM DIVE X 100 ML", "price": 90000, "priceCard": 115200, "cuota": 38400, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "9AM ROSA POUR FEMME CERRADO", "price": 84000, "priceCard": 107520, "cuota": 35840, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "9 AM YELLOW", "price": 81000, "priceCard": 103680, "cuota": 34560, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "9pm clasico negro", "price": 80000, "priceCard": 102399, "cuota": 34133, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "9PM ELIXIR CERRADO", "price": 97000, "priceCard": 124161, "cuota": 41387, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "9PM NIGTH OUT CERRADO", "price": 119000, "priceCard": 152319, "cuota": 50773, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "9PM  Femme Violeta", "price": 81000, "priceCard": 103680, "cuota": 34560, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "9pm rebel CERRADO", "price": 106000, "priceCard": 135681, "cuota": 45227, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SUPREMACY COLLECTOR  X 100", "price": 130000, "priceCard": 166401, "cuota": 55467, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "TURATHI BLUE EDP 90ML", "price": 107000, "priceCard": 136959, "cuota": 45653, "sinStock": true, "estado": "(SIN STOCK)"}], "Ahmed Al Maghribi": [{"excelName": "KAAF", "price": 109000, "priceCard": 139521, "cuota": 46507, "sinStock": false, "estado": "En Stock Aura"}], "Al Haramain": [{"excelName": "AL HARAMAIN AMBER OUD GOLD X 120ML  cerrado", "price": 114000, "priceCard": 145920, "cuota": 48640, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "AL HARAMAIN AQUA DUBAI X\\ 100 ML CERRADO", "price": 111000, "priceCard": 142080, "cuota": 47360, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "AL HARAMAIN DUBAI NIGTH  X\\ 100 ML CERRADO", "price": 118000, "priceCard": 151041, "cuota": 50347, "sinStock": true, "estado": "(SIN STOCK)"}], "Al Wataniah": [{"excelName": "AMEERATI", "price": 66000, "priceCard": 84480, "cuota": 28160, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "BAREEQ AL DHAHAB", "price": 69000, "priceCard": 88320, "cuota": 29440, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "SABAH AL WARD", "price": 69000, "priceCard": 88320, "cuota": 29440, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SABAH AL WARD DELILAH VIOLETA", "price": 72000, "priceCard": 92160, "cuota": 30720, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "DURRAT AL AROS", "price": 67000, "priceCard": 85761, "cuota": 28587, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "KAYAN CLASSIC", "price": 68000, "priceCard": 87039, "cuota": 29013, "sinStock": false, "estado": "Revisar Stock Aura"}], "Arabiyat Prestige": [{"excelName": "MARWA", "price": 121000, "priceCard": 154881, "cuota": 51627, "sinStock": false, "estado": "Revisar Stock Aura"}], "Armaf": [{"excelName": "BEACH PARTY", "price": 85000, "priceCard": 108801, "cuota": 36267, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "CDN BLING", "price": 93000, "priceCard": 119040, "cuota": 39680, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "CDN ICONIC X 105 ML", "price": 92000, "priceCard": 117759, "cuota": 39253, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "CDN INTENSE HOMBRE EDT X 105  CLASICO", "price": 86000, "priceCard": 110079, "cuota": 36693, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "CDN MILESTONE X105", "price": 82000, "priceCard": 104961, "cuota": 34987, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "CDN MUJER MALEKAX106", "price": 88000, "priceCard": 112641, "cuota": 37547, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "CDN MUJER ROSA X105", "price": 88000, "priceCard": 112641, "cuota": 37547, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "cdn untold x 105", "price": 94000, "priceCard": 120321, "cuota": 40107, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "cdn URBAN ELIXIR", "price": 94000, "priceCard": 120321, "cuota": 40107, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "DUBAI MIDNIGHT", "price": 106000, "priceCard": 135681, "cuota": 45227, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "DUNESCAPE", "price": 118000, "priceCard": 151041, "cuota": 50347, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "CHECKMATE KING", "price": 94000, "priceCard": 120321, "cuota": 40107, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ODDYSEY AQUA", "price": 89000, "priceCard": 113919, "cuota": 37973, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "oddysey white", "price": 89000, "priceCard": 113919, "cuota": 37973, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "ODYSEY CANDEE", "price": 69000, "priceCard": 88320, "cuota": 29440, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "odysey limoni", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "ODYSSEY ARTISTO", "price": 89000, "priceCard": 113919, "cuota": 37973, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "ODYSSEY GO MANGO", "price": 82000, "priceCard": 104961, "cuota": 34987, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "ODYSSEY HOMME", "price": 70000, "priceCard": 89601, "cuota": 29867, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "odyssey MEGA", "price": 76000, "priceCard": 97281, "cuota": 32427, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "ODYSSEY SKY MANDARINE  100", "price": 78000, "priceCard": 99840, "cuota": 33280, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "ODYSSEY SKY MANDARINE  ELIXIR  100 ML", "price": 92000, "priceCard": 117759, "cuota": 39253, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "odyssey spectra", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "ODYSSEY NEXUS", "price": 110000, "priceCard": 140799, "cuota": 46933, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "Preciux men  X 55 ML", "price": 118000, "priceCard": 151041, "cuota": 50347, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "PRIECiUX MUJER GOLD  X  55 ML", "price": 117000, "priceCard": 149760, "cuota": 49920, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "YUM YUM X 100 HELADO ROSA", "price": 92000, "priceCard": 117759, "cuota": 39253, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "CLUB DE NUIT ELITE", "price": 143000, "priceCard": 183039, "cuota": 61013, "sinStock": true, "estado": "(SIN STOCK)"}], "Bharara": [{"excelName": "BAHARA  ROME EXTRADOSE", "price": 90000, "priceCard": 115200, "cuota": 38400, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "BAHARA KING X 100 ML", "price": 114000, "priceCard": 145920, "cuota": 48640, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "BAHARA REY DE REYES EDP X 100 ML", "price": 131000, "priceCard": 167679, "cuota": 55893, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "BAHARA KING SOLEIL", "price": 134000, "priceCard": 171519, "cuota": 57173, "sinStock": false, "estado": "En Stock Aura"}], "Dumont": [{"excelName": "NITRO RED INTENSLEY", "price": 96000, "priceCard": 122880, "cuota": 40960, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "NITRO RED", "price": 87000, "priceCard": 111360, "cuota": 37120, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "NITRO WHITE", "price": 91000, "priceCard": 116481, "cuota": 38827, "sinStock": false, "estado": "En Stock Aura"}], "Emper": [{"excelName": "satallion 88", "price": 77000, "priceCard": 98559, "cuota": 32853, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "stallion 53", "price": 73000, "priceCard": 93441, "cuota": 31147, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "stallion donna intense", "price": 81000, "priceCard": 103680, "cuota": 34560, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "stallion uomo intense", "price": 79000, "priceCard": 101121, "cuota": 33707, "sinStock": false, "estado": "En Stock Aura"}], "French Avenue": [{"excelName": "AETHER", "price": 92000, "priceCard": 117759, "cuota": 39253, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "AMBER EMPIRE", "price": 105000, "priceCard": 134400, "cuota": 44800, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "ATLANTIS", "price": 96000, "priceCard": 122880, "cuota": 40960, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "COMSIK TONKA", "price": 98000, "priceCard": 125439, "cuota": 41813, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "LIQUID  BRUN  X 100 ML", "price": 103000, "priceCard": 131841, "cuota": 43947, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "LIQUID  BRUN   LIMITED EDITION X150ML", "price": 141000, "priceCard": 180480, "cuota": 60160, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ROYAL SEQUIOA", "price": 87000, "priceCard": 111360, "cuota": 37120, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SPECTRE GOST", "price": 96000, "priceCard": 122880, "cuota": 40960, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "veneno blanco", "price": 89000, "priceCard": 113919, "cuota": 37973, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "VENENO NEGRO", "price": 100000, "priceCard": 128001, "cuota": 42667, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "VULCAN BAIE", "price": 85000, "priceCard": 108801, "cuota": 36267, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "Vulcan feu", "price": 94000, "priceCard": 120321, "cuota": 40107, "sinStock": false, "estado": "Poco Stock Aura"}, {"excelName": "VULCAN FRIDAY", "price": 94000, "priceCard": 120321, "cuota": 40107, "sinStock": false, "estado": "Revisar Stock Aura"}], "Jo Milano": [{"excelName": "GAME OF SPADES FULL HOUSE 100ML", "price": 180000, "priceCard": 230400, "cuota": 76800, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "GAME OF SPADES ROYALE 100ML", "price": 177000, "priceCard": 226560, "cuota": 75520, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "GAME OF SPADES WILDCARD 100ML PARFUM", "price": 170000, "priceCard": 217599, "cuota": 72533, "sinStock": true, "estado": "(SIN STOCK)"}], "Lattafa": [{"excelName": "AJWAD", "price": 63000, "priceCard": 80640, "cuota": 26880, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "AJWAD PINK", "price": 79000, "priceCard": 101121, "cuota": 33707, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "AL QIAM GOLD", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "AMETHYST X 100 (violeta)", "price": 70000, "priceCard": 89601, "cuota": 29867, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "art of universe", "price": 107000, "priceCard": 136959, "cuota": 45653, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ASAD BOURBON X 100", "price": 92000, "priceCard": 117759, "cuota": 39253, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ASAD ELIXIR X 100", "price": 87000, "priceCard": 111360, "cuota": 37120, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ASad X 100 ML", "price": 79000, "priceCard": 101121, "cuota": 33707, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ATLAS X 60 ML", "price": 83000, "priceCard": 106239, "cuota": 35413, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "ATLAS GLACIAL VALLEY", "price": 101000, "priceCard": 129279, "cuota": 43093, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "confidential gold x 100", "price": 68000, "priceCard": 87039, "cuota": 29013, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ECLAIRE", "price": 95000, "priceCard": 121599, "cuota": 40533, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "EMAAN X 100 AZUL", "price": 73000, "priceCard": 93441, "cuota": 31147, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "FAKAR BLACK MEN", "price": 74000, "priceCard": 94719, "cuota": 31573, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "FAKAR GOLD", "price": 88000, "priceCard": 112641, "cuota": 37547, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "FAKAR PLATIN", "price": 70000, "priceCard": 89601, "cuota": 29867, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "FAKAR ROSE", "price": 77000, "priceCard": 98559, "cuota": 32853, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "HABIK 100ML EDP Hombre", "price": 72000, "priceCard": 92160, "cuota": 30720, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HABIK 100ML EDP MUJER", "price": 75000, "priceCard": 96000, "cuota": 32000, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "HAYA", "price": 82000, "priceCard": 104961, "cuota": 34987, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "HER CONFESION MUJER", "price": 101000, "priceCard": 129279, "cuota": 43093, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HIS CONFESION HOMBRE X 100 ML", "price": 101000, "priceCard": 129279, "cuota": 43093, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HONOR & GLORY", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "Poco Stock Aura"}, {"excelName": "khamrah", "price": 83000, "priceCard": 106239, "cuota": 35413, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "khamrah  WAHA X 100 LANZAMIENTO", "price": 102000, "priceCard": 130560, "cuota": 43520, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "KHAMRAH DUKHAN", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "khamrah qawa", "price": 73000, "priceCard": 93441, "cuota": 31147, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "KINGDOM MEN X 100", "price": 84000, "priceCard": 107520, "cuota": 35840, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "MAHIR  honor  bLANCO LANZAMIENTO", "price": 79000, "priceCard": 101121, "cuota": 33707, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "MAHIR  LEGACY", "price": 84000, "priceCard": 107520, "cuota": 35840, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "MAYAR CHERRY", "price": 69000, "priceCard": 88320, "cuota": 29440, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "MAYAR NATURAL", "price": 72000, "priceCard": 92160, "cuota": 30720, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "MAYAR ROSA", "price": 70000, "priceCard": 89601, "cuota": 29867, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "musamam white blanco", "price": 101000, "priceCard": 129279, "cuota": 43093, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "musaman black intense", "price": 103000, "priceCard": 131841, "cuota": 43947, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "OPULENT DUBAI", "price": 75000, "priceCard": 96000, "cuota": 32000, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "OUD FOR GLORY X 100", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "QAED AL FURSAN NEGRO", "price": 67000, "priceCard": 85761, "cuota": 28587, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "QAED AL FURSAN UNLIMITED", "price": 60000, "priceCard": 76800, "cuota": 25600, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "QAED AL FURSAN UNTAMED", "price": 60000, "priceCard": 76800, "cuota": 25600, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "QUIMAH MUJER", "price": 67000, "priceCard": 85761, "cuota": 28587, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "VINTAGE RADIO", "price": 84000, "priceCard": 107520, "cuota": 35840, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "yara candy", "price": 81000, "priceCard": 103680, "cuota": 34560, "sinStock": false, "estado": "Poco Stock Aura"}, {"excelName": "YARA ELIXIR X 100", "price": 79000, "priceCard": 101121, "cuota": 33707, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "YARA MOI BLANCO x100", "price": 72000, "priceCard": 92160, "cuota": 30720, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "YARA ROSA", "price": 79000, "priceCard": 101121, "cuota": 33707, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "YARA TOUS x 100", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "ANGHAM", "price": 80000, "priceCard": 102399, "cuota": 34133, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAYAATI AL MALEKI", "price": 70000, "priceCard": 89601, "cuota": 29867, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAYAATI GOLD", "price": 63000, "priceCard": 80640, "cuota": 26880, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "JASOOR", "price": 76000, "priceCard": 97281, "cuota": 32427, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "NOBLE BLUSH", "price": 78000, "priceCard": 99840, "cuota": 33280, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SUBLIME X 100 ML", "price": 83000, "priceCard": 106239, "cuota": 35413, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "SUMMIT X 100 ML", "price": null, "priceCard": null, "cuota": null, "sinStock": true, "estado": "(SIN STOCK)"}], "Maison Alhambra": [{"excelName": "ALPINE SPORT", "price": 94000, "priceCard": 120321, "cuota": 40107, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "CHANTS", "price": 72000, "priceCard": 92160, "cuota": 30720, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "LA VOIE", "price": 74000, "priceCard": 94719, "cuota": 31573, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "DARK DOOR INTENSE", "price": 80000, "priceCard": 102399, "cuota": 34133, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "DARK DOOR SPORT", "price": 80000, "priceCard": 102399, "cuota": 34133, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "DELILAH", "price": 81000, "priceCard": 103680, "cuota": 34560, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "DELILAH BLANC", "price": 76000, "priceCard": 97281, "cuota": 32427, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "GLACIER BOLD x100ml", "price": 62000, "priceCard": 79359, "cuota": 26453, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "GLACIER GOLD x100ml", "price": 70000, "priceCard": 89601, "cuota": 29867, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "LEONIE", "price": 87000, "priceCard": 111360, "cuota": 37120, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "JEAN LOWE inmortal EDP  100 ML  HOMBRE", "price": 76000, "priceCard": 97281, "cuota": 32427, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "JEAN LOWE VIBE EDP  100 ML  HOMBRE", "price": 71000, "priceCard": 90879, "cuota": 30293, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "PACIFIC BLUE", "price": 68000, "priceCard": 87039, "cuota": 29013, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "PHILOS PURA", "price": 67000, "priceCard": 85761, "cuota": 28587, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "REYNA", "price": 67000, "priceCard": 85761, "cuota": 28587, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SALVO  INTENSE", "price": 80000, "priceCard": 102399, "cuota": 34133, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SALVO EDP", "price": 78000, "priceCard": 99840, "cuota": 33280, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SALVO ELIXIR X 60", "price": 78000, "priceCard": 99840, "cuota": 33280, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "sceptre malachite x 100 ML", "price": 72000, "priceCard": 92160, "cuota": 30720, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "SO CANDID", "price": 81000, "priceCard": 103680, "cuota": 34560, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "YEAH PARFUM", "price": 69000, "priceCard": 88320, "cuota": 29440, "sinStock": false, "estado": "Revisar Stock Aura"}], "Mykonos": [{"excelName": "GLITCH", "price": 97000, "priceCard": 124161, "cuota": 41387, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "REFLECTION", "price": 97000, "priceCard": 124161, "cuota": 41387, "sinStock": false, "estado": "Revisar Stock Aura"}], "Rasasi": [{"excelName": "HAWAS BLACK", "price": 105000, "priceCard": 134400, "cuota": 44800, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAWAS CLASICO X 100", "price": 76000, "priceCard": 97281, "cuota": 32427, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "HAWAS DIVA", "price": 97000, "priceCard": 124161, "cuota": 41387, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAWAS ELIXIR", "price": 84000, "priceCard": 107520, "cuota": 35840, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAWAS FIRE", "price": 92000, "priceCard": 117759, "cuota": 39253, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAWAS FOR HER", "price": 67000, "priceCard": 85761, "cuota": 28587, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAWAS ICE", "price": 86000, "priceCard": 110079, "cuota": 36693, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "HAWAS KOBRA", "price": 90000, "priceCard": 115200, "cuota": 38400, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "HAWAS MALIBU", "price": 84000, "priceCard": 107520, "cuota": 35840, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "HAWAS TROPICAL", "price": 86000, "priceCard": 110079, "cuota": 36693, "sinStock": false, "estado": "En Stock Aura"}, {"excelName": "HAWAS VERDE", "price": 96000, "priceCard": 122880, "cuota": 40960, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "HAWAS CHROME", "price": 103000, "priceCard": 131841, "cuota": 43947, "sinStock": false, "estado": "Revisar Stock Aura"}], "Riffs": [{"excelName": "MOMENTO", "price": 88000, "priceCard": 112641, "cuota": 37547, "sinStock": true, "estado": "(SIN STOCK)"}, {"excelName": "FREEZE", "price": 114000, "priceCard": 145920, "cuota": 48640, "sinStock": false, "estado": ""}, {"excelName": "FREEZE IN FLAMES", "price": 118000, "priceCard": 151041, "cuota": 50347, "sinStock": false, "estado": ""}], "Rayhaan": [{"excelName": "RAYHAAN AMAZONICA", "price": 117000, "priceCard": 149760, "cuota": 49920, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN AQUATICA", "price": 88000, "priceCard": 112641, "cuota": 37547, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN AZUL", "price": 106000, "priceCard": 135681, "cuota": 45227, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN CORIUM", "price": 90000, "priceCard": 115200, "cuota": 38400, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN CRIMSON", "price": 99000, "priceCard": 126720, "cuota": 42240, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN ELIXIR", "price": 85000, "priceCard": 108801, "cuota": 36267, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN ITALIA", "price": 119000, "priceCard": 152319, "cuota": 50773, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN JUNGLE VIBE", "price": 89000, "priceCard": 113919, "cuota": 37973, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN LION", "price": 79000, "priceCard": 101121, "cuota": 33707, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN NOCTURNO EDP", "price": 91000, "priceCard": 116481, "cuota": 38827, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN NOCTURNO EDP ELIXIR", "price": 83000, "priceCard": 106239, "cuota": 35413, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN OBSIDIAN", "price": 94000, "priceCard": 120321, "cuota": 40107, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN PACIFIC", "price": 78000, "priceCard": 99840, "cuota": 33280, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN PACIFIC AURA", "price": 90000, "priceCard": 115200, "cuota": 38400, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN TERRA", "price": 90000, "priceCard": 115200, "cuota": 38400, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN TROPICAL VIVES", "price": 84000, "priceCard": 107520, "cuota": 35840, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN VALHALLA", "price": 87000, "priceCard": 111360, "cuota": 37120, "sinStock": false, "estado": "Revisar Stock Aura"}, {"excelName": "RAYHAAN WOLF", "price": 90000, "priceCard": 115200, "cuota": 38400, "sinStock": false, "estado": "Revisar Stock Aura"}]};
  applyUpdates(FALLBACK_UPDATES);

  // 2. Consultar Google Sheets en vivo y refrescar la tienda automáticamente
  const liveUrl = SHEET_CSV_URL + (SHEET_CSV_URL.includes("?") ? "&" : "?") + "_cb=" + Date.now();
  fetch(liveUrl, { cache: "no-store" })
    .then(res => {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.text();
    })
    .then(csvText => {
      const rows = parseCSV(csvText);
      const liveMap = {};
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r || r.length < 4) continue;
        const rawBrand = String(r[0] || "").trim();
        const rawFrag = String(r[1] || "").trim();
        if (!rawBrand || !rawFrag || rawBrand.toLowerCase() === "marca") continue;
        if (rawFrag.toUpperCase().startsWith("RESUMEN") || rawFrag.toUpperCase().startsWith("TOTAL")) continue;

        const webBrand = BRAND_MAP[rawBrand.toUpperCase()] || rawBrand;
        const priceEfvo = parseArs(r[3]);
        const price3C = parseArs(r[4]);
        const cuota = parseArs(r[5]);
        const oldPriceRef = parseArs(r[6]);
        const estado = String(r[10] || "").trim();
        const sinStock = estado.toUpperCase().includes("SIN STOCK");

        if (!liveMap[webBrand]) liveMap[webBrand] = [];
        liveMap[webBrand].push({
          excelName: rawFrag,
          price: priceEfvo,
          priceCard: price3C,
          cuota: cuota,
          oldPriceRef: oldPriceRef,
          sinStock: sinStock,
          estado: estado
        });
      }

      if (Object.keys(liveMap).length > 0) {
        applyUpdates(liveMap);
        if (typeof window.__IGRIS_REFRESH_UI === "function") {
          window.__IGRIS_REFRESH_UI();
        }
      }
    })
    .catch(err => {
      console.warn("IGRIS Sync: usando precios locales de respaldo.", err);
    });
})();
