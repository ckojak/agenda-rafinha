// Gera o hash bcrypt da senha da administradora.
// Uso: npm run hash-password -- "senha-forte-aqui"
// Saída: o hash (começa com $2b$...) — cole em ADMIN_PASSWORD_HASH na Vercel.
// Nunca suba a senha em texto claro para o Git.
import bcrypt from 'bcryptjs';

const password = process.argv[2];
if (!password || password.length < 8) {
  console.error('Uso: npm run hash-password -- "senha-com-ao-menos-8-caracteres"');
  process.exit(1);
}

const hash = await bcrypt.hash(password, 10);
console.log('\nCole este hash na variável ADMIN_PASSWORD_HASH (Vercel e .env local):\n');
console.log(hash);
console.log('');
