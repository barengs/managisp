import React from 'react';
import { QRCodeSVG } from 'qrcode.react';

export interface VoucherRenderData {
  num: number;
  username: string;
  password: string;
  profile: string;
  validity: string;
  time_limit: string;
  data_limit: string;
  price: string;
  comment: string;
  hotspot_name: string;
  dns_name: string;
  logo_url?: string | null;
  show_qr: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/// Renders a declarative voucher template safely without eval or server-side PHP execution.
export const VoucherCard: React.FC<{
  htmlBody: string;
  cssBody: string;
  data: VoucherRenderData;
}> = ({ htmlBody, cssBody, data }) => {
  const isVc = data.username === data.password;
  const loginUrl = `http://${data.dns_name}/login?username=${encodeURIComponent(data.username)}&password=${encodeURIComponent(data.password)}`;

  let processed = htmlBody;

  // Conditional blocks: {{#if is_vc}}...{{else}}...{{/if}}
  processed = processed.replace(
    /\{\{#if is_vc\}\}([\s\S]*?)\{\{else\}\}([\s\S]*?)\{\{\/if\}\}/g,
    (_, vcBlock, upBlock) => (isVc ? vcBlock : upBlock),
  );
  processed = processed.replace(
    /\{\{#if logo_url\}\}([\s\S]*?)\{\{\/if\}\}/g,
    (_, block) => (data.logo_url ? block : ''),
  );
  processed = processed.replace(
    /\{\{#if show_qr\}\}([\s\S]*?)\{\{\/if\}\}/g,
    (_, block) => (data.show_qr ? block : ''),
  );

  const replacements: Record<string, string> = {
    '{{num}}': String(data.num),
    '{{username}}': escapeHtml(data.username),
    '{{password}}': escapeHtml(data.password),
    '{{profile}}': escapeHtml(data.profile),
    '{{validity}}': escapeHtml(data.validity),
    '{{time_limit}}': escapeHtml(data.time_limit === '0' ? '' : data.time_limit),
    '{{data_limit}}': escapeHtml(data.data_limit),
    '{{price}}': escapeHtml(data.price),
    '{{comment}}': escapeHtml(data.comment),
    '{{hotspot_name}}': escapeHtml(data.hotspot_name),
    '{{dns_name}}': escapeHtml(data.dns_name),
    '{{logo_url}}': escapeHtml(data.logo_url || ''),
  };

  for (const [k, v] of Object.entries(replacements)) {
    processed = processed.split(k).join(v);
  }

  const [beforeQr, afterQr] = processed.split('{{qrcode}}');

  return (
    <div className="inline-block align-top">
      <style>{cssBody}</style>
      {afterQr !== undefined ? (
        <div className="inline-block">
          <div dangerouslySetInnerHTML={{ __html: beforeQr }} />
          {data.show_qr && (
            <div className="inline-flex items-center justify-center p-1 bg-white">
              <QRCodeSVG value={loginUrl} size={68} />
            </div>
          )}
          <div dangerouslySetInnerHTML={{ __html: afterQr }} />
        </div>
      ) : (
        <div dangerouslySetInnerHTML={{ __html: processed }} />
      )}
    </div>
  );
};
