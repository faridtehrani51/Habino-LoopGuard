import { Client } from '../types';

/**
 * Validate invoice counterpart presence, format, activity, and tenant ownership.
 */
export function validateInvoiceClientId(
  rawClientId: unknown,
  availableClients: Client[] = [],
  options?: {
    tenantId?: string;
    isProforma?: boolean;
    allowInactive?: boolean;
  }
): {
  isValid: boolean;
  clientId?: string;
  client?: Client;
  errorFa?: string;
  errorCode?: 'MISSING_CLIENT' | 'INVALID_FORMAT' | 'INJECTION_DETECTED' | 'CLIENT_NOT_FOUND' | 'CLIENT_INACTIVE' | 'TENANT_MISMATCH';
} {
  if (rawClientId === null || rawClientId === undefined) {
    return {
      isValid: false,
      errorCode: 'MISSING_CLIENT',
      errorFa: 'ثبت سند بدون مخاطب مجاز نیست.'
    };
  }

  const clientIdStr = typeof rawClientId === 'string' ? rawClientId.trim() : String(rawClientId).trim();

  if (!clientIdStr) {
    return {
      isValid: false,
      errorCode: 'MISSING_CLIENT',
      errorFa: 'ثبت سند بدون مخاطب مجاز نیست.'
    };
  }

  const forbiddenLiterals = ['null', 'undefined', 'nan', '[object object]', '0', 'none', 'false', '""', "''"];
  if (forbiddenLiterals.includes(clientIdStr.toLowerCase())) {
    return {
      isValid: false,
      errorCode: 'MISSING_CLIENT',
      errorFa: 'ثبت سند بدون مخاطب مجاز نیست.'
    };
  }

  if (/[<>'";\\`]/.test(clientIdStr) || /\s/.test(clientIdStr)) {
    return {
      isValid: false,
      errorCode: 'INJECTION_DETECTED',
      errorFa: 'شناسه مخاطب (client_id) حاوی کاراکترهای غیرمجاز است.'
    };
  }

  const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;
  const standardIdentifierRegex = /^[a-zA-Z0-9_\-.:]{2,128}$/;

  if (!uuidRegex.test(clientIdStr) && !standardIdentifierRegex.test(clientIdStr)) {
    return {
      isValid: false,
      errorCode: 'INVALID_FORMAT',
      errorFa: 'فرمت شناسه طرف‌حساب (client_id) نامعتبر است.'
    };
  }

  if (availableClients && availableClients.length > 0) {
    const matchedClient = availableClients.find(client => client.id === clientIdStr);
    if (!matchedClient) {
      return {
        isValid: false,
        errorCode: 'CLIENT_NOT_FOUND',
        errorFa: 'طرف‌حساب مورد نظر در فهرست اشخاص سامانه یافت نشد یا حذف گردیده است.'
      };
    }

    if (options?.tenantId && matchedClient.tenantId && matchedClient.tenantId !== 'tenant-main') {
      if (options.tenantId !== 'all' && matchedClient.tenantId !== options.tenantId) {
        return {
          isValid: false,
          errorCode: 'TENANT_MISMATCH',
          errorFa: 'مخاطب انتخاب‌شده متعلق به این سازمان/مستأجر نیست.'
        };
      }
    }

    const clientState = matchedClient as Client & { isActive?: boolean; status?: string };
    const isInactive = clientState.isActive === false ||
      matchedClient.is_deleted === true ||
      clientState.status === 'inactive' ||
      matchedClient.metadata?.isActive === false;

    if (isInactive && !options?.allowInactive) {
      return {
        isValid: false,
        errorCode: 'CLIENT_INACTIVE',
        errorFa: 'طرف‌حساب انتخاب‌شده غیرفعال یا حذف شده است و امکان صدور سند برای آن وجود ندارد.'
      };
    }

    return {
      isValid: true,
      clientId: clientIdStr,
      client: matchedClient
    };
  }

  return {
    isValid: true,
    clientId: clientIdStr
  };
}
