import { login } from './auth';

await login().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
