// Prints everything the app says aloud as JSON, for make.py.
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { voiceTexts } = await server.ssrLoadModule('/scripts/voice/texts.ts');
process.stdout.write(JSON.stringify(voiceTexts()));
await server.close();
