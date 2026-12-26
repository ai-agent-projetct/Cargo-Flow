// Outgoing e-mail of the clone: the first active Outgoing Mail Server record
// (Administration > Manage > Email), else the SMTP_* settings of the .env.
// Server passwords are stored encrypted, outside the record, and are never
// returned by a read.
const crypto = require('crypto');
const R = require('./registry');

const MS = 'ir.mail_server';
const MASK = '********';
const err = (status, message) => Object.assign(new Error(message), { statusCode: status });
const NOT_SET = 'E-mail is not set up: add an Outgoing Mail Server (Administration > Manage > Email), or set SMTP_HOST / SMTP_USER / SMTP_PASS in the backend .env.';

const key = () => {
  if (!process.env.JWT_SECRET) throw err(422, 'JWT_SECRET must be set in the backend .env before a mail password can be saved.');
  return crypto.scryptSync(process.env.JWT_SECRET, 'cf-mail-server', 32);
};
const encrypt = (text) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
};
const decrypt = (b64) => {
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};

const secretWhere = (id) => ({ model: 'cf.mail.secret', ref_id: String(id) });
const saveSecret = async (id, enc) => {
  await R.OgRef.destroy({ where: secretWhere(id) });
  if (enc) await R.OgRef.create({ ...secretWhere(id), name: 'secret', data: { enc } });
};
const passwordOf = async (id) => {
  const r = await R.OgRef.findOne({ where: secretWhere(id), raw: true });
  if (!r) return '';
  const data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  try { return decrypt(data.enc); } catch (e) { throw err(422, 'The saved mail password can no longer be read (JWT_SECRET changed): enter it again on the Outgoing Mail Server.'); }
};

const activeServer = async () => (R.MODELS[MS] ? R.MODELS[MS].findOne({ where: { active: true }, order: [['sequence', 'ASC'], ['id', 'ASC']], raw: true }) : null);
const ready = async () => !!(await activeServer()) || !!(process.env.SMTP_USER && process.env.SMTP_PASS);
const transportOf = async (s) => {
  const pass = await passwordOf(s.id);
  return require('nodemailer').createTransport({
    host: s.smtp_host, port: Number(s.smtp_port) || 25, secure: s.smtp_encryption === 'ssl',
    ...(s.smtp_encryption === 'starttls' ? { requireTLS: true } : {}), ...(s.smtp_encryption === 'none' ? { ignoreTLS: true } : {}),
    ...(s.smtp_user ? { auth: { user: s.smtp_user, pass } } : {}),
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
};
const addresses = (value) => {
  const all = String(value || '').split(/[,;\s]+/).filter(Boolean);
  const bad = all.filter((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  if (!all.length || bad.length) throw err(422, bad.length ? `Not a valid e-mail address: ${bad.join(', ')}` : 'Enter at least one valid e-mail address.');
  return all;
};
/** Send, or throw the reason. */
const send = async ({ to, subject, html, text, attachments = [] }) => {
  if (!(await ready())) throw err(422, NOT_SET);
  const s = await activeServer();
  if (!s) {
    const res = await require('../utils/emailService').sendEmail({ to: addresses(to).join(','), subject, html, text, attachments });
    if (!res.success) throw err(502, `The e-mail could not be sent: ${res.error}`);
    return true;
  }
  try {
    await (await transportOf(s)).sendMail({ from: `CargoFlo <${s.from_filter || process.env.EMAIL_FROM || s.smtp_user || 'no-reply@localhost'}>`, to: addresses(to).join(','), subject, html, text, attachments });
  } catch (e) {
    if (e.statusCode) throw e;
    throw err(502, `The e-mail could not be sent: ${e.message}`);
  }
  return true;
};

module.exports = { MS, MASK, NOT_SET, encrypt, decrypt, saveSecret, transportOf, ready, send, addresses };
