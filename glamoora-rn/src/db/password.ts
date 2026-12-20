/** Client-side password policy (the hosted backend enforces the same rule). */
export function passwordProblem(pass: string): string | null {
  if (pass.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(pass) || !/\d/.test(pass)) return 'Password must include letters and numbers.';
  return null;
}
