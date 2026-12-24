import React from 'react';
import { InvoiceTemplate } from '../../types';

interface InvoiceTemplateThumbnailProps {
  template: InvoiceTemplate;
  primaryColor: string;
}

export const InvoiceTemplateThumbnail: React.FC<InvoiceTemplateThumbnailProps> = ({
  template,
  primaryColor
}) => (
  <div
    aria-hidden="true"
    data-template-thumb={template}
    className={`invoice-template-thumb invoice-template-thumb-${template}`}
    style={{ '--invoice-thumb-brand': primaryColor } as React.CSSProperties}
  >
    <div className="invoice-template-thumb-header">
      <span className="invoice-template-thumb-logo" />
      <span className="invoice-template-thumb-title" />
      <span className="invoice-template-thumb-meta" />
    </div>
    <div className="invoice-template-thumb-parties">
      <span />
      <span />
    </div>
    <div className="invoice-template-thumb-table">
      <span />
      <span />
      <span />
    </div>
    <div className="invoice-template-thumb-footer">
      <span />
      <span />
    </div>
  </div>
);
