// Sample messages for the Mail tests.
export const PLAIN = [
  "From: Ann Example <ann@example.com>",
  "To: Me <me@desk.test>, bo@example.com",
  "Cc: cy@example.com",
  "Subject: Lunch on Friday?",
  "Date: Tue, 24 Nov 2026 09:30:00 +0000",
  "Message-ID: <lunch-1@example.com>",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Are you free for lunch on Friday? The usual place.",
  "",
].join("\r\n");

export const REPLY = [
  "From: Bo <bo@example.com>",
  "To: ann@example.com",
  "Subject: Re: Lunch on Friday?",
  "Date: Tue, 24 Nov 2026 10:00:00 +0000",
  "Message-ID: <lunch-2@example.com>",
  "In-Reply-To: <lunch-1@example.com>",
  "References: <lunch-1@example.com>",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Count me in.",
  "",
  "> Are you free for lunch on Friday?",
  "",
].join("\r\n");

export const HTML_WITH_INLINE = [
  "From: =?UTF-8?B?w4lsb2lzZQ==?= <eloise@example.fr>",
  "To: me@desk.test",
  "Subject: =?UTF-8?B?Q2Fmw6kgbWVudQ==?=",
  "Date: Wed, 25 Nov 2026 08:00:00 +0100",
  "Message-ID: <menu@example.fr>",
  "MIME-Version: 1.0",
  'Content-Type: multipart/related; boundary="b1"',
  "",
  "--b1",
  "Content-Type: text/html; charset=utf-8",
  "",
  '<p>Today\'s <b>menu</b> <img src="cid:logo@x"><script>alert(1)</script><img src="https://track.example/p.gif"></p>',
  "--b1",
  "Content-Type: image/png",
  "Content-ID: <logo@x>",
  "Content-Disposition: inline",
  "Content-Transfer-Encoding: base64",
  "",
  "iVBORw0KGgo=",
  "--b1",
  'Content-Type: application/pdf; name="menu.pdf"',
  'Content-Disposition: attachment; filename="menu.pdf"',
  "Content-Transfer-Encoding: base64",
  "",
  "JVBERi0xLjQK",
  "--b1--",
  "",
].join("\r\n");

export function spamMail(i: number): string {
  return [
    `From: Prize Desk <winner${i}@lottery.example>`,
    "To: me@desk.test",
    `Subject: You won a FREE prize ${i}`,
    `Message-ID: <spam-${i}@lottery.example>`,
    "",
    "Claim your free cash prize now, winner! Click to claim.",
    "",
  ].join("\r\n");
}

export function hamMail(i: number): string {
  return [
    "From: Colleague <colleague@work.example>",
    "To: me@desk.test",
    `Subject: Notes from the meeting ${i}`,
    `Message-ID: <ham-${i}@work.example>`,
    "",
    "Here are the notes from today's planning meeting and the agenda for next week.",
    "",
  ].join("\r\n");
}
