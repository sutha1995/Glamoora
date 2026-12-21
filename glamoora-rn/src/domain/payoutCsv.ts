export interface PayoutCsvRow {
  providerName: string;
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  net: number;
  count: number;
  references: string[];
}

function csvCell(value: string): string {
  let cell = value;
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

/** One bank-ready row per provider in a payout run, with CSV-safe text cells. */
export function buildPayoutCsv(rows: PayoutCsvRow[], runLabel: string): string {
  const header = [
    'Provider',
    'Bank',
    'Account Number',
    'Account Holder',
    'Net Amount (MYR)',
    'Payout Count',
    'Payout References',
    'Payout Run',
  ];
  const body = rows.map((row) =>
    [
      row.providerName,
      row.bankName,
      row.accountNumber,
      row.accountHolderName,
      row.net.toFixed(2),
      String(row.count),
      row.references.join('; '),
      runLabel,
    ]
      .map(csvCell)
      .join(',')
  );
  return [header.join(','), ...body].join('\r\n');
}
