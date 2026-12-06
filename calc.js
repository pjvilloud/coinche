/* Coinche — moteur de calcul (aucune dépendance).
 * Utilisable dans le navigateur (window.Coinche) et sous Node (module.exports).
 */
(function (root) {
  'use strict';

  var CAPOT = 250;              // valeur d'un capot / contrat capot
  var TOTALS = { classique: 162, sa: 162, ta: 258 };   // 152 + 10 de der ; TA : 4 × 62 + 10 de der
  var TA_NUM = 162, TA_DEN = 258;                      // ratio exact (l'ancien 0.6279 donnait 161 pour 258)

  var DEFAULT_RULES = {
    plusQueDefense: true,   // l'attaque doit aussi faire plus que la défense (82 mini à 80)
    arrondi: true,          // arrondi des points à la dizaine (5 → au-dessus)
    comptage: 'points',     // 'points' : points faits + contrat | 'contrat' : contrat seul
    chuteAnnoncesAtt: true  // en cas de chute, les annonces de l'attaque vont à la défense
  };

  function total(mode) { return TOTALS[mode] || 162; }

  /* Points réels -> points ramenés sur 162 (Tout Atout seulement). Valeur exacte (fractionnaire). */
  function convert(real, mode) {
    return mode === 'ta' ? real * TA_NUM / TA_DEN : real;
  }

  /* Arrondi à la dizaine, 5 vers le haut (82 -> 80, 85 -> 90). Tolérance flottante incluse. */
  function round10(n) { return Math.floor((n + 5 + 1e-9) / 10) * 10; }

  function clampInt(v, min, max) {
    v = parseInt(v, 10);
    if (isNaN(v)) v = 0;
    return Math.max(min, Math.min(max, v));
  }

  function mergeRules(r) {
    var out = {}, k;
    for (k in DEFAULT_RULES) out[k] = DEFAULT_RULES[k];
    if (r) for (k in r) if (r[k] !== undefined) out[k] = r[k];
    return out;
  }

  /**
   * Calcule une donne.
   * d = {
   *   contrat: 80..180 | 250 (capot annoncé),
   *   mode: 'classique' | 'sa' | 'ta',
   *   attReal: points réels de l'attaque (cartes + 10 de der),
   *   capot: true si l'attaque a fait tous les plis,
   *   belote: 'att' | 'def' | null,
   *   annAtt, annDef: annonces (hors belote) retenues pour chaque camp,
   *   coinche: 1 | 2 | 4
   * }
   */
  function scoreDonne(d, rules) {
    rules = mergeRules(rules);
    var mode = d.mode || 'classique';
    var T = total(mode);
    var capot = !!d.capot;
    var attReal = capot ? T : clampInt(d.attReal, 0, T);
    var defReal = T - attReal;
    var belAtt = d.belote === 'att' ? 20 : 0;
    var belDef = d.belote === 'def' ? 20 : 0;
    var annAtt = Math.max(0, parseInt(d.annAtt, 10) || 0);
    var annDef = Math.max(0, parseInt(d.annDef, 10) || 0);
    var mult = d.coinche === 4 ? 4 : d.coinche === 2 ? 2 : 1;
    var contrat = parseInt(d.contrat, 10) || 80;
    var capotAnnonce = contrat === CAPOT;

    // Points de cartes ramenés sur 162 (exacts) ; un capot vaut 250 quel que soit le mode.
    var attConv = capot ? CAPOT : convert(attReal, mode);
    var defConv = capot ? 0 : convert(defReal, mode);

    // Total pris en compte pour réussir : cartes + belote + annonces de l'attaque.
    var attPourContrat = attConv + belAtt + annAtt;
    var defPourChute = defConv + belDef;          // les annonces ne servent pas à faire chuter

    var made;
    if (capotAnnonce) made = capot;
    else {
      made = attPourContrat >= contrat;
      if (made && rules.plusQueDefense) made = attPourContrat > defPourChute;
    }

    var r = rules.arrondi ? round10 : function (n) { return Math.floor(n + 1e-9); };
    var attCards = capot ? CAPOT : r(attConv);
    var defCards = capot ? 0 : r(defConv);
    var valeurContrat = contrat * mult;

    var att, def, detail = [];
    if (made) {
      if (mult > 1) {
        // Contrat coinché réussi : l'attaque prend tout.
        att = (capot ? CAPOT : 160) + valeurContrat + belAtt + annAtt + annDef;
        def = belDef;
        detail.push('Coinché réussi : ' + (capot ? CAPOT : 160) + ' + ' + contrat + '×' + mult);
      } else if (rules.comptage === 'contrat') {
        att = valeurContrat + belAtt + annAtt;
        def = belDef + annDef;
      } else {
        att = attCards + valeurContrat + belAtt + annAtt;
        def = defCards + belDef + annDef;
      }
    } else {
      att = belAtt;  // la belote reste toujours acquise
      var base = rules.comptage === 'contrat' && mult === 1 ? 0 : 160;
      def = base + valeurContrat + belDef + annDef + (rules.chuteAnnoncesAtt ? annAtt : 0);
      if (!rules.chuteAnnoncesAtt) att += annAtt;
    }

    return {
      made: made,
      total: T,
      attReal: attReal, defReal: defReal,
      attConv: attConv, defConv: defConv,
      attCards: attCards, defCards: defCards,
      att: att, def: def,
      mult: mult, contrat: contrat, capotAnnonce: capotAnnonce
    };
  }

  /* Plus petit nombre de points réels de l'attaque permettant de réussir (null si impossible sans capot). */
  function minAttaque(d, rules) {
    var T = total(d.mode);
    if (parseInt(d.contrat, 10) === CAPOT) return null;
    for (var x = 0; x <= T; x++) {
      var c = {}; for (var k in d) c[k] = d[k];
      c.attReal = x; c.capot = false;
      if (scoreDonne(c, rules).made) return x;
    }
    return null;
  }

  /* Tables Tout Atout générées à partir de l'algorithme (donc toujours cohérentes avec la calculette). */
  function tablesToutAtout(rules) {
    var contrats = [], points = [], x, c;
    for (c = 80; c <= 160; c += 10) {
      var m = minAttaque({ contrat: c, mode: 'ta' }, rules);
      contrats.push({ contrat: c, attaque: m, defense: m === null ? 0 : TOTALS.ta - m + 1 });
    }
    var rr = mergeRules(rules);
    var r = rr.arrondi ? round10 : function (n) { return Math.floor(n + 1e-9); };
    var cur = null;
    for (x = 0; x <= TOTALS.ta; x++) {
      var v = r(convert(x, 'ta'));
      if (!cur || cur.marque !== v) { cur = { marque: v, de: x, a: x }; points.push(cur); }
      else cur.a = x;
    }
    return { contrats: contrats, points: points };
  }

  var api = {
    CAPOT: CAPOT, TOTALS: TOTALS, DEFAULT_RULES: DEFAULT_RULES,
    total: total, convert: convert, round10: round10,
    scoreDonne: scoreDonne, minAttaque: minAttaque, tablesToutAtout: tablesToutAtout
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Coinche = api;
})(this);
