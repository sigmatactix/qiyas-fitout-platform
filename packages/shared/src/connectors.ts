export type ConnectorProvider =
  | 'google_drive'
  | 'gmail'
  | 'microsoft_365'
  | 'dropbox'
  | 'whatsapp_business'
  | 'telegram_bot'
  | 'google_calendar'
  | 'zoho_books'
  | 'quickbooks'
  | 'xero'
  | 'oracle_bridge'
  | 'peppol_asp'
  | 'uae_pass_esign'
  | 'custom_webhook';

export interface ConnectorCatalogItem {
  provider: ConnectorProvider;
  name: string;
  category: 'Storage & docs' | 'Email & calendar' | 'Messaging' | 'Accounting & ERP' | 'UAE compliance' | 'Automation';
  description: string;
  authType: 'OAuth 2.0' | 'API key' | 'Bot token' | 'Webhook HMAC' | 'CSV / API bridge';
  complianceNote: string;
  configFields: Array<{ key: string; label: string; placeholder: string; secret?: boolean }>;
}

export const CONNECTOR_CATALOG: readonly ConnectorCatalogItem[] = [
  {
    provider: 'google_drive',
    name: 'Google Drive',
    category: 'Storage & docs',
    description: 'Watch project folders for BOQs, photos, CAD PDFs and export client proposals straight to Drive.',
    authType: 'OAuth 2.0',
    complianceNote: 'Least-privilege drive.file scope; tenant-isolated folder IDs.',
    configFields: [
      { key: 'rootFolderId', label: 'Root folder ID', placeholder: 'e.g. 1K2LOlK2L9...' },
      { key: 'syncDirection', label: 'Sync direction', placeholder: 'pull | push | bidirectional' },
      { key: 'clientEmail', label: 'Service / workspace account', placeholder: 'ops@company.ae' },
    ],
  },
  {
    provider: 'gmail',
    name: 'Gmail / Google Workspace',
    category: 'Email & calendar',
    description: 'Ingest RFQ emails and supplier quotes; send approved proposals and follow-ups.',
    authType: 'OAuth 2.0',
    complianceNote: 'Human approval required before outbound sends; PII redacted prior to external AI.',
    configFields: [
      { key: 'senderAddress', label: 'Sender email', placeholder: 'proposals@company.ae' },
      { key: 'watchLabel', label: 'RFQ watch label', placeholder: 'RFQs' },
    ],
  },
  {
    provider: 'microsoft_365',
    name: 'Microsoft 365 (OneDrive / Outlook)',
    category: 'Storage & docs',
    description: 'Sync SharePoint/OneDrive folders and Outlook RFQ threads via Microsoft Graph.',
    authType: 'OAuth 2.0',
    complianceNote: 'Scoped Graph permissions per site/drive only.',
    configFields: [
      { key: 'tenantDomain', label: 'M365 tenant domain', placeholder: 'company.onmicrosoft.com' },
      { key: 'siteId', label: 'SharePoint site / folder', placeholder: '/Fitout-Projects' },
    ],
  },
  {
    provider: 'dropbox',
    name: 'Dropbox',
    category: 'Storage & docs',
    description: 'Receive legacy CAD drawings and photo drops from external designers.',
    authType: 'OAuth 2.0',
    complianceNote: 'App-folder scoped access recommended.',
    configFields: [
      { key: 'folderPath', label: 'Watched folder path', placeholder: '/Projects' },
    ],
  },
  {
    provider: 'whatsapp_business',
    name: 'WhatsApp Business API',
    category: 'Messaging',
    description: 'Send opt-in proposal links, milestone notices, and escalation alerts.',
    authType: 'API key',
    complianceNote: 'TDRA Res. 56/57 & Meta opt-in strictly required. Zero scraped cold blasts.',
    configFields: [
      { key: 'phoneNumberId', label: 'Meta phone number ID', placeholder: '1234567890' },
      { key: 'wabaId', label: 'Business account ID', placeholder: '9876543210' },
      { key: 'accessToken', label: 'Permanent token', placeholder: 'Stored encrypted', secret: true },
    ],
  },
  {
    provider: 'telegram_bot',
    name: 'Telegram Bot (Internal)',
    category: 'Messaging',
    description: 'Notify owners and branch managers of approvals, escalations, and urgent walk-ins.',
    authType: 'Bot token',
    complianceNote: 'Internal staff only; callback signatures verified.',
    configFields: [
      { key: 'chatId', label: 'Approval group chat ID', placeholder: '-100...' },
      { key: 'botToken', label: 'Bot token', placeholder: '123456:ABC...', secret: true },
    ],
  },
  {
    provider: 'google_calendar',
    name: 'Google Calendar',
    category: 'Email & calendar',
    description: 'Schedule site surveys, authority inspections, and handover walkthroughs.',
    authType: 'OAuth 2.0',
    complianceNote: 'Stores UTC timestamps rendered in Asia/Dubai.',
    configFields: [
      { key: 'calendarId', label: 'Calendar ID', placeholder: 'primary' },
    ],
  },
  {
    provider: 'zoho_books',
    name: 'Zoho Books',
    category: 'Accounting & ERP',
    description: 'Two-way sync for customers, vendors, POs, bills, payments, and tax ledgers.',
    authType: 'OAuth 2.0',
    complianceNote: 'Preserves UAE 5% VAT tax codes and TRN.',
    configFields: [
      { key: 'organizationId', label: 'Organization ID', placeholder: 'Zoho org ID' },
      { key: 'region', label: 'Data center', placeholder: 'ae | com' },
    ],
  },
  {
    provider: 'quickbooks',
    name: 'QuickBooks Online',
    category: 'Accounting & ERP',
    description: 'Push certified IPCs, invoices, supplier bills, and cost codes to finance.',
    authType: 'OAuth 2.0',
    complianceNote: 'AED currency & VAT mapping required.',
    configFields: [
      { key: 'realmId', label: 'Company realm ID', placeholder: 'Realm ID' },
    ],
  },
  {
    provider: 'xero',
    name: 'Xero',
    category: 'Accounting & ERP',
    description: 'Sync contacts, bills, invoices, and tracking categories across branches.',
    authType: 'OAuth 2.0',
    complianceNote: 'Maps branches to Xero tracking categories.',
    configFields: [
      { key: 'tenantId', label: 'Xero tenant ID', placeholder: 'UUID' },
    ],
  },
  {
    provider: 'oracle_bridge',
    name: 'Oracle / Tally ERP Bridge',
    category: 'Accounting & ERP',
    description: 'Export/import LPOs, cost codes, and journals cleanly without single-operator dependency.',
    authType: 'CSV / API bridge',
    complianceNote: 'Reconciles against internal audit hash before import.',
    configFields: [
      { key: 'endpointUrl', label: 'Bridge endpoint or folder', placeholder: 'https://erp.internal/api' },
      { key: 'format', label: 'Export format', placeholder: 'csv | json' },
    ],
  },
  {
    provider: 'peppol_asp',
    name: 'Peppol PINT-AE ASP (e-Invoicing)',
    category: 'UAE compliance',
    description: 'Submit mandatory B2B/B2G structured XML tax invoices to the FTA 5-corner network.',
    authType: 'API key',
    complianceNote: 'Phase 1 (≥ AED 50M): Jan 1, 2027. Phase 2 (< AED 50M): ASP Mar 31, 2027 / go-live Jul 1, 2027.',
    configFields: [
      { key: 'aspProvider', label: 'Accredited Service Provider', placeholder: 'Provider name' },
      { key: 'endpointUrl', label: 'ASP API endpoint', placeholder: 'https://asp.example.ae/v1' },
      { key: 'apiKey', label: 'ASP API key', placeholder: 'Stored encrypted', secret: true },
    ],
  },
  {
    provider: 'uae_pass_esign',
    name: 'UAE PASS / QES e-Signature',
    category: 'UAE compliance',
    description: 'Qualified electronic signatures for binding contracts, VOs, and IPCs.',
    authType: 'OAuth 2.0',
    complianceNote: 'Aligned with UAE Federal Decree-Law No. 46 of 2021.',
    configFields: [
      { key: 'clientId', label: 'Trust provider client ID', placeholder: 'Client ID' },
    ],
  },
  {
    provider: 'custom_webhook',
    name: 'Custom Webhook / Notion / n8n',
    category: 'Automation',
    description: 'Emit HMAC-signed events for external Notion trackers or optional client automations.',
    authType: 'Webhook HMAC',
    complianceNote: 'Exclude internal margin fields from outbound webhook payloads.',
    configFields: [
      { key: 'targetUrl', label: 'HTTPS webhook URL', placeholder: 'https://hooks.example.com/qiyas' },
      { key: 'signingSecret', label: 'HMAC signing secret', placeholder: 'Stored encrypted', secret: true },
    ],
  },
] as const;

export const CONNECTOR_PROVIDERS = CONNECTOR_CATALOG.map((c) => c.provider);
