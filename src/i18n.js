// -----------------------------------------------------------------------------
// Texts shown in Gladys (connection status, buttons, device and feature
// names), in English and French. Names are 30 characters at most. The Tigo
// brand appears only where it says where the data comes from (API Terms 2.2
// (b) and 3.7): the "Tigo – " prefix of the devices and the attribution of
// the status; never in the store name, a feature or an action.
// -----------------------------------------------------------------------------

/** The text of `texts` in `language`, English otherwise. */
export const word = (texts, language) => texts[language] ?? texts.en;

const both = (en, fr) => ({ en, fr });

/** Two messages one after the other, in each language. */
export const join = (...messages) =>
  both(messages.map((m) => m.en).join(' '), messages.map((m) => m.fr).join(' '));

/** "25 s" / "25 min" / "3 h". */
export function age(ms) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 120) return both(`${seconds} s`, `${seconds} s`);
  const minutes = Math.round(seconds / 60);
  if (minutes < 120) return both(`${minutes} min`, `${minutes} min`);
  const hours = Math.round(minutes / 60);
  return both(`${hours} h`, `${hours} h`);
}

/** A number of kWh, as shown: "1,234.5 kWh" / "1 234,5 kWh". */
const kwh = (value) =>
  both(
    `${value.toLocaleString('en-US', { maximumFractionDigits: 3 })} kWh`,
    `${value.toLocaleString('fr-FR', { maximumFractionDigits: 3 }).replace(/\u202f|\u00a0/g, ' ')} kWh`,
  );

/**
 * The device name starts with this, then the name of the system (20
 * characters at most): the attribution of the data on the dashboards.
 */
export const DEVICE_PREFIX = both('Tigo – ', 'Tigo – ');

export const FEATURE_NAMES = {
  power: both('Solar power', 'Puissance solaire'),
  production_index: both('Solar production (index)', 'Production solaire (index)'),
  production_30min: both('Solar production (30 min)', 'Production solaire (30 min)'),
  daily_production: both('Production today (kWh)', 'Production du jour (kWh)'),
  alerts: both('Recent alerts', 'Alertes récentes'),
  status: both('System status', 'État du système'),
};

/** Attribution of the data shown (API Terms, section 3.7). */
export const SOURCE = both('Data: Tigo Energy.', 'Données : Tigo Energy.');

export const T = {
  missingUser: both(
    'Enter the user name (e-mail) of your Tigo EI account, then save.',
    'Saisissez l’identifiant (e-mail) de votre compte Tigo EI, puis enregistrez.',
  ),
  badUser: both(
    'This user name is not valid (1 to 254 characters, no control character nor ":").',
    'Cet identifiant n’est pas valide (1 à 254 caractères, sans caractère de contrôle ni « : »).',
  ),
  missingPassword: both(
    'Enter the password of your Tigo EI account, then save.',
    'Saisissez le mot de passe de votre compte Tigo EI, puis enregistrez.',
  ),
  badPassword: both(
    'This password is not valid (1 to 256 characters, no control character).',
    'Ce mot de passe n’est pas valide (1 à 256 caractères, sans caractère de contrôle).',
  ),
  refused: both(
    'The Tigo cloud refused this user name or password (HTTP 401). Nothing more is sent with them: enter others, or click "Test the connection" to try them again once.',
    'Le cloud Tigo a refusé cet identifiant ou ce mot de passe (HTTP 401). Plus rien n’est envoyé avec eux : saisissez-en d’autres, ou cliquez sur « Tester la connexion » pour les essayer une fois.',
  ),
  denied: both(
    'The Tigo cloud denies API access (HTTP 403): most likely no active EI Premium subscription (the API needs one). Tried again later.',
    'Le cloud Tigo refuse l’accès à l’API (HTTP 403) : probablement pas d’abonnement EI Premium actif (l’API en demande un). Nouvel essai plus tard.',
  ),
  tokenDenied: both(
    'The Tigo cloud refuses the new session (HTTP 401 right after the login): tried again later.',
    'Le cloud Tigo refuse la nouvelle session (HTTP 401 juste après la connexion) : nouvel essai plus tard.',
  ),
  noSystem: both(
    'This Tigo account has no system readable through the API.',
    'Ce compte Tigo n’a aucun système lisible par l’API.',
  ),
  storeUnreadable: both(
    'The /data volume of the integration cannot be read: nothing is sent until it can (read again every 10 s).',
    'Le volume /data de l’intégration est illisible : rien n’est envoyé tant qu’il l’est (relu toutes les 10 s).',
  ),
  configUnread: both(
    'The configuration could not be read from Gladys: tried again shortly.',
    'La configuration n’a pas pu être lue depuis Gladys : nouvel essai sous peu.',
  ),
  connecting: both('Reading the Tigo cloud…', 'Lecture du cloud Tigo…'),
  ok: (count) =>
    both(
      `Connected: ${count} system${count > 1 ? 's' : ''} read.`,
      `Connecté : ${count} système${count > 1 ? 's' : ''} lu${count > 1 ? 's' : ''}.`,
    ),
  stale: (ago) =>
    both(
      `Last data ${ago.en} old (at night or the gateway offline): not published.`,
      `Dernières données d’il y a ${ago.fr} (la nuit, ou passerelle hors ligne) : non publiées.`,
    ),
  noTime: both(
    'A summary came without a readable date: its values are not published.',
    'Un résumé est arrivé sans date lisible : ses valeurs ne sont pas publiées.',
  ),
  systemFailed: (count) =>
    both(
      `${count} system${count > 1 ? 's' : ''} not readable now (tried again later).`,
      `${count} système${count > 1 ? 's' : ''} illisible${count > 1 ? 's' : ''} pour l’instant (nouvel essai plus tard).`,
    ),
  held: (names) =>
    both(
      `Index held back (jump or drop): ${names.join(', ')}. If it is right, click "Accept the held indexes".`,
      `Index retenu (saut ou baisse) : ${names.join(', ')}. S’il est juste, cliquez sur « Accepter les index retenus ».`,
    ),
  failed: (reason) =>
    both(
      `Reading the Tigo cloud failed (${reason}).`,
      `La lecture du cloud Tigo a échoué (${reason}).`,
    ),
  rateLimited: (left) =>
    both(
      `The Tigo cloud asks to slow down (HTTP 429): paused for ${left.en}.`,
      `Le cloud Tigo demande de ralentir (HTTP 429) : pause de ${left.fr}.`,
    ),
  unavailable: (left) =>
    both(
      `The Tigo cloud is unavailable (HTTP 5xx): paused for ${left.en}.`,
      `Le cloud Tigo est indisponible (HTTP 5xx) : pause de ${left.fr}.`,
    ),
  budget: (left) =>
    both(
      `Daily number of requests reached: paused for ${left.en}.`,
      `Nombre de requêtes du jour atteint : pause de ${left.fr}.`,
    ),
  nextRead: (left) => both(`Next read in ${left.en}.`, `Prochaine lecture dans ${left.fr}.`),
  busy: both('A read is already running.', 'Une lecture est déjà en cours.'),
  cooldown: both('Tested less than 30 s ago.', 'Testé il y a moins de 30 s.'),
  accept: {
    nothing: both('No index is held back.', 'Aucun index n’est retenu.'),
    done: (names, values) =>
      both(
        `Accepted: ${names.map((n, i) => `${n} ${kwh(values[i]).en}`).join(', ')}. Taken at the next read.`,
        `Accepté : ${names.map((n, i) => `${n} ${kwh(values[i]).fr}`).join(', ')}. Pris à la prochaine lecture.`,
      ),
  },
};
