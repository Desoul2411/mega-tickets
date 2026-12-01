import { SMTPServer } from 'smtp-server';

export const SMTP_PRIVATE_MARKER = 'synthetic-private-smtp-diagnostic';

interface ReceivedMail {
  recipients: string[];
  content: string;
}

export async function startSmtpFixture() {
  const accepted: ReceivedMail[] = [];
  let attempts = 0;
  let refusals = 0;
  const server = new SMTPServer({
    disabledCommands: ['AUTH', 'STARTTLS'],
    onData(stream, session, done) {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.once('error', done);
      stream.once('end', () => {
        attempts += 1;
        if (refusals > 0) {
          refusals -= 1;
          done(Object.assign(new Error(SMTP_PRIVATE_MARKER), { responseCode: 451 }));
          return;
        }
        accepted.push({
          recipients: session.envelope.rcptTo.map((recipient) => recipient.address),
          content: Buffer.concat(chunks).toString('utf8'),
        });
        done();
      });
    },
  });
  const close = () => new Promise<void>((resolve) => server.close(resolve));

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.server.address();
  if (!address || typeof address === 'string') {
    await close();
    throw new Error('SMTP fixture has no loopback port');
  }
  return {
    host: '127.0.0.1',
    port: address.port,
    accepted,
    get attempts() { return attempts; },
    refuse(count: number) { refusals = count; },
    close,
  };
}
