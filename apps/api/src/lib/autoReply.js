// Decides whether an incoming message is an automatic reply (out of office, vacation reply, helpdesk
// acknowledgement, "do not reply" mailbox) rather than a person answering. Pure function, no imports
// except the shared text normaliser, so it can be tested alone.
//
// A match is logged on the lead as "Automatic reply, not counted" and the lead stays in "contacted",
// so the follow-up still goes out. A miss means a real reply is logged normally. When in doubt the
// rules below lean toward "this is a person", because wrongly ignoring a real reply is worse.
// Zoho's message list gives the subject and a short preview only, not the mail headers, so the
// standard Auto-Submitted header is not checked.

import { normalizeForMatch } from './optOut.js'

// Subject lines. Input is normalised: lowercase, accents removed.
// The patterns go through the same normaliser as the text (final sigma, Arabic hamza, accents), so they match.
const compile = (list) => new RegExp(normalizeForMatch(list.join('|')))

const SUBJECT_RE = compile([
  // English
  'automatic reply', 'auto.?reply', 'autoreply', '^auto:', 'out of (the )?office', 'out-of-office',
  'away from (the )?office', 'vacation reply', 'holiday reply', 'automated (reply|response|message)',
  'undeliverable', 'delivery status', 'mail delivery',
  // Greek
  'αυτοματη απαντηση', 'αυτοματο μηνυμα', 'εκτος γραφειου', 'απουσια',
  // Romanian
  'raspuns automat', 'mesaj automat', 'in afara biroului', 'absent din birou',
  // Polish
  'odpowiedz automatyczna', 'automatyczna odpowiedz', 'autoodpowiedz', 'nieobecnosc', 'poza biurem',
  // German
  'automatische antwort', 'automatische ruckantwort', 'abwesenheit', 'abwesenheitsnotiz',
  // French
  'reponse automatique', 'message d\'absence', 'absence du bureau', 'absent du bureau',
  // Spanish / Portuguese / Italian
  'respuesta automatica', 'fuera de (la )?oficina', 'resposta automatica', 'fora do escritorio',
  'risposta automatica', 'fuori ufficio', 'fuori sede',
  // Turkish / Dutch / Czech
  'pedido de apoio ao cliente', 'otomatik (yanit|cevap)', 'ofis disinda', 'automatisch antwoord', 'afwezigheid', 'automaticka odpoved',
  // Arabic
  'رد تلقائي', 'الرد التلقائي', 'رد الي', 'خارج المكتب',
])

// The first lines of the message (the preview). Strong phrases only.
const BODY_RE = compile([
  // English
  'i am (currently |presently )?(out of|away from) (the )?office', 'i will be (out of|away from) (the )?office',
  'i am currently away', 'i am on (annual |maternity |paternity )?(leave|vacation|holiday)',
  'this is an automated (reply|response|message|email)', 'automatic reply', 'automated response',
  'this is an auto.?generated', 'do not reply to this (email|message)', 'please do not reply',
  'mailbox is (not monitored|unattended)', 'we have received your (email|message|enquiry|inquiry|request)',
  'your (email|message|enquiry|inquiry|request) has been received', 'thank you for (contacting|reaching out to) us',
  'ticket (number|no|#)',
  // Greek
  'ειμαι εκτος γραφειου', 'δεν ειμαι στο γραφειο', 'αυτοματο μηνυμα', 'αυτοματη απαντηση',
  // Romanian
  'sunt in afara biroului', 'sunt in concediu', 'raspuns automat', 'mesaj generat automat', 'nu raspundeti la acest mesaj',
  // Polish
  'jestem nieobecny', 'jestem nieobecna', 'jestem poza biurem', 'automatyczna odpowiedz', 'wiadomosc wygenerowana automatycznie',
  // German
  'ich bin (derzeit |zur zeit )?(nicht im buro|abwesend)', 'automatisch generiert', 'automatische antwort',
  // French / Spanish / Italian
  'je suis (actuellement )?absent', 'reponse automatique', 'message automatique',
  'estoy fuera de la oficina', 'respuesta automatica', 'sono fuori ufficio', 'risposta automatica',
  // Portuguese
  'confirmamos a rececao', 'recebemos a sua mensagem', 'nao responda a este e-?mail', 'e-?mail automatico', 'mensagem automatica',
  // Receipt acknowledgements in other languages
  'hemos recibido su (mensaje|correo)', 'nous avons bien recu votre', 'wir haben ihre (nachricht|e-?mail|anfrage) erhalten',
  'abbiamo ricevuto (la tua|la sua) (richiesta|e-?mail|messaggio)', 'am primit mesajul dumneavoastra',
  'otrzymalismy (twoja|panstwa) wiadomosc', 'λαβαμε το μηνυμα σασ',
  // Turkish / Arabic
  'ofis disinda', 'otomatik yanit', 'خارج المكتب', 'رد تلقائي',
])

// Mailboxes nobody reads.
const SENDER_RE = /^(no-?reply|do-?not-?reply|donotreply|auto-?reply|autoresponder|noreply-[\w.-]+|notifications?|mailer-daemon|postmaster)@/i

const clean = (t) => normalizeForMatch(t).replace(/\s+/g, ' ').trim()

export function looksLikeAutoReply(subject, summary, from = '') {
  if (SENDER_RE.test(String(from).trim())) return true
  if (SUBJECT_RE.test(clean(subject))) return true
  return BODY_RE.test(clean(summary).slice(0, 400))
}
