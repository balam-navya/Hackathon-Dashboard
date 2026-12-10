const nodemailer = require('nodemailer');
const config = require('../config/env');

let cachedTransporter = null;
let cachedTransportKey = '';
let emailQueueTail = Promise.resolve();
let lastEmailDispatchedAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueueEmailTask(taskFn) {
  const run = async () => {
    const paceMs = Math.max(0, Number(config.trafficGuard?.emailPaceMs) || 0);
    if (paceMs > 0 && lastEmailDispatchedAt > 0) {
      const waitMs = paceMs - (Date.now() - lastEmailDispatchedAt);
      if (waitMs > 0) {
        await sleep(waitMs);
      }
    }
    lastEmailDispatchedAt = Date.now();
    return taskFn();
  };

  const next = emailQueueTail.then(run, run);
  emailQueueTail = next.catch(() => {});
  return next;
}

function isResendConfigured() {
  return Boolean(String(config.resend?.apiKey || '').trim());
}

function isSmtpConfigured() {
  return Boolean(
    String(config.smtp.host || '').trim() &&
      String(config.smtp.user || '').trim() &&
      String(config.smtp.pass || '').trim()
  );
}

function isEmailConfigured() {
  return isResendConfigured() || isSmtpConfigured();
}

function getSmtpPassword() {
  const rawPass = String(config.smtp.pass || '').trim();
  const host = String(config.smtp.host || '').trim().toLowerCase();
  // Gmail App Passwords are often pasted with spaces ("xxxx xxxx xxxx xxxx")
  return host.includes('gmail') ? rawPass.replace(/\s+/g, '') : rawPass;
}

function getTransporter() {
  const user = String(config.smtp.user || '').trim();
  const pass = getSmtpPassword();
  const host = String(config.smtp.host || '').trim();
  const port = Number(config.smtp.port) || 587;
  const secure = Boolean(config.smtp.secure || port === 465);
  const key = `${host}:${port}:${secure}:${user}`;

  if (!cachedTransporter || cachedTransportKey !== key) {
    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass }
    });
    cachedTransportKey = key;
  }
  return cachedTransporter;
}

async function sendViaResend({ to, subject, text, html }, attempt = 1) {
  const apiKey = String(config.resend?.apiKey || '').trim();
  const fromAddress = String(
    config.resend?.from || config.smtp?.from || 'Spheronix Technology Pvt. Ltd. <support@spheronixtechnology.in>'
  ).trim();

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: fromAddress,
      to: [to],
      subject,
      text,
      html
    })
  });

  if (res.status === 429 && attempt < 3) {
    await sleep(900 * attempt);
    return sendViaResend({ to, subject, text, html }, attempt + 1);
  }

  if (!res.ok) {
    let errText = '';
    try {
      const payload = await res.json();
      errText = payload?.message || payload?.name || JSON.stringify(payload);
    } catch {
      errText = await res.text().catch(() => '');
    }
    throw new Error(`Resend API error (${res.status}): ${errText || res.statusText}`);
  }

  return { sent: true, method: 'resend' };
}

async function dispatchEmail({ to, subject, text, html, priority = false }) {
  const resendReady = isResendConfigured();
  const smtpReady = isSmtpConfigured();
  if (!resendReady && !smtpReady) {
    return { sent: false, method: 'unconfigured' };
  }

  const sendDirect = async () => {
    if (resendReady) {
      try {
        return await sendViaResend({ to, subject, text, html });
      } catch (resendErr) {
        if (!smtpReady) {
          throw resendErr;
        }
        console.warn('[EmailService] Resend delivery failed, falling back to SMTP:', resendErr.message);
      }
    }

    const transporter = getTransporter();
    const fromAddress = String(config.smtp.from || config.smtp.user).trim();

    await transporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html
    });

    return { sent: true, method: 'smtp' };
  };

  if (priority) {
    return sendDirect();
  }
  return enqueueEmailTask(sendDirect);
}

async function sendOtpEmail({ to, fullName, role, otp, expiresInMinutes }) {
  const resendReady = isResendConfigured();
  const smtpReady = isSmtpConfigured();
  if (!resendReady && !smtpReady) {
    return { sent: false, method: 'unconfigured' };
  }

  const subject = 'Your Spheronix Portal Login Verification OTP';
  const text = [
    `Hello ${fullName},`,
    '',
    `Your 6-digit verification OTP for the Spheronix College Registration & Ranking Portal (${role}) is: ${otp}`,
    '',
    `This code expires in ${expiresInMinutes} minute(s). Do not share it with anyone.`,
    '',
    'Spheronix Technology Private Limited'
  ].join('\n');
  const html = `
      <div style="font-family: Arial, sans-serif; color: #1E1B2E; line-height: 1.5; max-width: 520px; border: 1px solid #E5DEFA; border-radius: 10px; padding: 24px; background: #FFFFFF;">
        <h2 style="margin: 0 0 8px; color: #5B3FD9;">Spheronix Hackathon Portal</h2>
        <p style="margin: 0 0 12px;">Hello <strong>${fullName}</strong>,</p>
        <p style="margin: 0 0 16px;">Use the following 6-digit one-time passcode to sign in as <strong>${role}</strong>:</p>
        <div style="margin: 18px 0; padding: 14px 18px; background: #F4F0FD; border: 1px solid #C4B5F7; border-radius: 8px; font-size: 26px; font-weight: 700; letter-spacing: 8px; text-align: center; color: #5B3FD9;">
          ${otp}
        </div>
        <p style="font-size: 13px; color: #4A4463; margin: 0;">
          This verification code expires in ${expiresInMinutes} minute(s). If you did not request this code, please ignore this email.
        </p>
      </div>
    `;

  return dispatchEmail({ to, subject, text, html, priority: true });
}

async function sendInvitationEmail({
  to,
  fullName,
  role,
  collegeName = '',
  portalUrl = '',
  inviteToken = '',
  isActivated = false
}) {
  const baseUrl = String(portalUrl || config.frontendUrl || 'http://localhost:3000').replace(/\/+$/, '');
  const inviteQuery = inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : '';
  const registerLink = `${baseUrl}/register${inviteQuery}`;
  const loginLink = `${baseUrl}/login${inviteQuery}`;
  const primaryLink = isActivated ? loginLink : registerLink;
  const displayName = fullName || to.split('@')[0];
  const scopeLabel = collegeName
    ? `College Scope: ${collegeName} (access restricted strictly to this institution)`
    : `Portal Scope: ${role} Access`;

  const subject = `Invitation to Spheronix Hackathon Institutional Portal (${role})`;
  const text = [
    `Hello ${displayName},`,
    '',
    `You have been invited to access the Spheronix College Registration & Ranking Portal as ${role}${
      collegeName ? ` (${collegeName})` : ''
    }.`,
    scopeLabel,
    '',
    isActivated
      ? `Sign in with your assigned role: ${loginLink}`
      : `1. Complete your registration & 2FA setup (Google Authenticator or Microsoft Authenticator): ${registerLink}`,
    ...(isActivated ? [] : [`2. Already registered? Sign in here: ${loginLink}`]),
    '',
    'Spheronix Technology Private Limited'
  ].join('\n');

  const html = `
      <div style="font-family: Arial, sans-serif; color: #1E1B2E; line-height: 1.55; max-width: 540px; border: 1px solid #E5DEFA; border-radius: 10px; padding: 24px; background: #FFFFFF;">
        <h2 style="margin: 0 0 8px; color: #5B3FD9;">Spheronix Hackathon Portal Invitation</h2>
        <p style="margin: 0 0 12px;">Hello <strong>${displayName}</strong>,</p>
        <p style="margin: 0 0 12px;">
          You have been invited to access the Spheronix College Registration &amp; Ranking Portal with the assigned role <strong>${role}</strong>${
            collegeName ? ` for <strong>${collegeName}</strong>` : ''
          }.
        </p>
        <div style="margin: 12px 0 18px; padding: 10px 14px; background: #F4F0FD; border: 1px solid #D9CEF9; border-radius: 8px; font-size: 13px; color: #31236E;">
          <strong>${scopeLabel}</strong>
        </div>
        <div style="margin: 18px 0;">
          <a href="${primaryLink}" style="display: inline-block; padding: 11px 20px; background: #5B3FD9; color: #FFFFFF; text-decoration: none; border-radius: 8px; font-weight: 600;">
            ${isActivated ? `Sign In as ${role}` : `Activate ${role} Account &amp; Setup 2FA`}
          </a>
        </div>
        <p style="font-size: 13px; color: #4A4463; margin: 0 0 8px;">
          Note: Use only <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> during 2FA setup.
        </p>
        <p style="font-size: 12.5px; color: #64748B; margin: 0;">
          ${isActivated ? 'Sign in link:' : 'Already activated? Sign in at'} <a href="${loginLink}" style="color: #5B3FD9;">${loginLink}</a>.
        </p>
      </div>
    `;

  return dispatchEmail({ to, subject, text, html, priority: true });
}

module.exports = {
  isResendConfigured,
  isSmtpConfigured,
  isEmailConfigured,
  sendOtpEmail,
  sendInvitationEmail
};
