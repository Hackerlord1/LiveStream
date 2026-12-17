import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { escapeHtml } from '@/lib/escape-html';

/** The forwarded body as plain text: the sender's HTML is never rendered in our inbox. */
function plainBody(email: { text?: string | null; html?: string | null }): string {
  if (email.text?.trim()) return email.text;
  if (email.html) {
    return email.html
      .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return 'No content available';
}

export async function POST(req: NextRequest) {
  try {
    console.log('📨 Webhook received at:', new Date().toISOString());

    const resendKey = process.env.RESEND_API_KEY;

    if (!resendKey) {
      console.error('❌ Missing RESEND_API_KEY');
      return new NextResponse('Server misconfiguration', { status: 500 });
    }

    const resend = new Resend(resendKey);

    const payload = await req.text();

    const id = req.headers.get('svix-id');
    const timestamp = req.headers.get('svix-timestamp');
    const signature = req.headers.get('svix-signature');

    if (!id || !timestamp || !signature) {
      console.error('❌ Missing webhook headers');
      return new NextResponse('Missing webhook headers', { status: 400 });
    }

    if (!process.env.RESEND_WEBHOOK_SECRET) {
      console.error('❌ Missing RESEND_WEBHOOK_SECRET');
      return new NextResponse('Server misconfiguration', { status: 500 });
    }

    let result;
    try {
      result = resend.webhooks.verify({
        payload,
        headers: {
          id,
          timestamp,
          signature,
        },
        webhookSecret: process.env.RESEND_WEBHOOK_SECRET,
      });
    } catch {
      // Bad or forged signature: the caller's fault, not a server error
      return new NextResponse('Invalid webhook signature', { status: 400 });
    }

    if (result.type !== 'email.received') {
      return NextResponse.json(
        {
          message: 'Ignored event',
          type: result.type,
        },
        { status: 200 }
      );
    }

    const emailId = result.data?.email_id;

    if (!emailId) {
      return new NextResponse('Missing email_id', { status: 400 });
    }

    const {
      data: email,
      error: emailError,
    } = await resend.emails.receiving.get(emailId);

    if (emailError) {
      console.error(emailError);
      return new NextResponse(
        `Failed to fetch email: ${emailError.message}`,
        { status: 500 }
      );
    }

    if (!email) {
      return new NextResponse('No email data returned', {
        status: 500,
      });
    }

    const recipientList = Array.isArray(email.to)
      ? email.to.join(', ')
      : String(email.to ?? '');

    const { error: sendError } = await resend.emails.send({
      from: 'Forwarded <noreply@inbound.bravestream.live>',
      to: [process.env.CONTACT_TO_EMAIL || 'hemankipkoechchir@gmail.com'],
      subject: `[Forwarded] ${email.subject || '(No subject)'}`.replace(/[\r\n]+/g, ' '),
      html: `
        <h2>New Email Received</h2>
        <p><strong>From:</strong> ${escapeHtml(email.from || 'Unknown sender')}</p>
        <p><strong>To:</strong> ${escapeHtml(recipientList)}</p>
        <p><strong>Subject:</strong> ${escapeHtml(email.subject || '(No subject)')}</p>
        <hr />
        <pre style="white-space: pre-wrap; font-family: inherit">${escapeHtml(plainBody(email))}</pre>
      `,
    });

    if (sendError) {
      console.error(sendError);
      return new NextResponse(
        `Failed to forward email: ${sendError.message}`,
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('💥 Webhook error:', error);
    return new NextResponse('Internal server error', {
      status: 500,
    });
  }
}