import assert from 'node:assert/strict';
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { chromium, type Browser, type Page } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { HabinoAccountingKernel } from '../src/lib/accountingKernel';
import {
  FinancialStateSnapshot,
  HabinoAtomicTransactionWrapper
} from '../src/lib/atomicTransactionWrapper';
import { BankAccount, Client } from '../src/types';

const resolveChromiumExecutablePath = (): string | undefined => {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) return undefined;
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell'
  ].filter(Boolean) as string[];
  return candidates.find(candidate => fs.existsSync(candidate));
};

const ROOT = process.cwd();
const DIST_SERVER = path.join(ROOT, 'dist', 'server.cjs');

const getFreePort = async (): Promise<number> =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 4199;
      srv.close(() => resolve(port));
    });
  });

const buildProductionArtifacts = () => {
  console.log('[E2E] Building fresh production client and server...');
  execSync('npm run build', {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: 'inherit'
  });
};

const startTestServer = async (port: number): Promise<ChildProcess> => {
  const child = spawn(process.execPath, [DIST_SERVER], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await new Promise<void>((resolve, reject) => {
    let startupOutput = '';
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) {
        child.kill('SIGTERM');
        reject(error);
      } else {
        resolve();
      }
    };
    const timeout = setTimeout(() => {
      finish(new Error(`Timed out waiting for E2E test server on port ${port}. ${startupOutput}`));
    }, 60_000);
    child.stdout?.on('data', chunk => { startupOutput += chunk.toString('utf8'); });
    child.stderr?.on('data', chunk => {
      const msg = chunk.toString('utf8');
      startupOutput += msg;
      if (msg.toLowerCase().includes('error') && !msg.includes('ExperimentalWarning')) {
        console.error('[E2E Server stderr]', msg.trim());
      }
    });
    child.once('error', error => finish(error));
    child.once('exit', code => {
      finish(new Error(`E2E test server exited early with code ${code}. ${startupOutput}`));
    });

    const probeReady = async () => {
      if (settled) return;
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/config/supabase`, {
          signal: AbortSignal.timeout(1_000)
        });
        if (response.ok) {
          finish();
          return;
        }
      } catch {
        // Continue probing until the server responds or startup times out.
      }
      if (!settled) setTimeout(() => { void probeReady(); }, 150);
    };
    void probeReady();
  });

  return child;
};

const seedTenantWorkspaceStorage = async (
  page: Page,
  role: 'tenant_owner' | 'tenant_cashier' | 'tenant_inventory' | 'tenant_auditor' = 'tenant_owner'
) => {
  const tenantId = 'tenant-main';
  const client: Client = {
    id: HabinoAccountingKernel.generateUUID(),
    tenantId,
    name: 'مشتری آزمون کارتکس E2E',
    type: 'individual',
    balance: 0
  };
  const bank: BankAccount = {
    id: HabinoAccountingKernel.generateUUID(),
    tenantId,
    accountType: 'bank',
    accountCode: '10102',
    accountTitle: 'بانک کارتکس اقساط E2E',
    bankName: 'بانک کارتکس اقساط E2E',
    accountNumber: 'E2E-001',
    holderName: 'آزمون E2E',
    balance: 0
  };
  const initialState: FinancialStateSnapshot = {
    invoices: [],
    accountingEntries: [],
    clients: [client],
    transactions: [],
    installments: [],
    checks: [],
    projects: [],
    bankAccounts: [bank]
  };
  const invoiceResult = HabinoAtomicTransactionWrapper.atomicRegisterInvoice(
    initialState,
    {
      tenantId,
      invoiceNumber: 'E2E-INSTALLMENT-CARDEX',
      type: 'service',
      status: 'pending',
      template: 'professional',
      date: '1405/03/01',
      clientId: client.id,
      clientName: client.name,
      items: [{
        id: 'e2e-installment-line',
        description: 'خدمات آزمون کارتکس اقساط',
        quantity: 1,
        unitPrice: 1_000_000,
        discount: 0,
        taxRate: 0,
        total: 1_000_000
      }],
      subtotal: 1_000_000,
      totalDiscount: 0,
      totalTax: 0,
      grandTotal: 1_000_000,
      amountPaid: 0,
      remainingAmount: 1_000_000
    },
    tenantId
  );
  const planResult = HabinoAtomicTransactionWrapper.atomicCreateInstallmentPlan(
    invoiceResult.nextState,
    {
      invoiceId: invoiceResult.invoice.id,
      totalInstallments: 2,
      firstDueDate: '1405/03/15',
      totalInterest: 0,
      totalServiceFee: 0,
      approvedBy: 'browser-e2e'
    },
    tenantId
  );
  const paymentResult = HabinoAtomicTransactionWrapper.atomicRecordInstallmentPayment(
    planResult.nextState,
    {
      installmentId: planResult.installments[0].id,
      amount: planResult.installments[0].amount,
      paymentMethod: 'bank',
      bankAccountId: bank.id,
      date: '1405/03/15',
      idempotencyKey: 'browser-e2e-cardex-payment'
    },
    tenantId
  );
  const installmentScenario = {
    bank: paymentResult.bankAccount || bank,
    client,
    invoices: paymentResult.nextState.invoices,
    transactions: paymentResult.nextState.transactions,
    installments: paymentResult.nextState.installments,
    entries: paymentResult.nextState.accountingEntries
  };

  await page.addInitScript(({ scenario, role }: {
    scenario: typeof installmentScenario;
    role: 'tenant_owner' | 'tenant_cashier' | 'tenant_inventory' | 'tenant_auditor';
  }) => {
    if (window.sessionStorage.getItem('habino_e2e_seeded')) return;
    window.sessionStorage.setItem('habino_e2e_seeded', '1');

    const tenantId = 'tenant-main';
    const userId = 'e2e-owner-1';
    const nowIso = new Date().toISOString();
    const futureIso = new Date(Date.now() + 90 * 86_400_000).toISOString();

    localStorage.setItem('habino_view_mode', 'classic');
    localStorage.setItem('habino_desktop_theme', 'light');
    localStorage.setItem('habino_theme_preset', 'turquoise-gold');

    localStorage.setItem('habino_tenants', JSON.stringify([
      {
        id: tenantId,
        name: 'فروشگاه نمونه تست E2E',
        guildType: 'commercial',
        ownerName: 'کاربر آزمایشی',
        ownerEmail: 'owner-e2e@habino.local',
        createdAt: nowIso,
        subscription: {
          plan: 'professional',
          status: 'active',
          maxUsers: 5,
          startDate: nowIso,
          expiryDate: futureIso,
          trialDaysRemaining: 0,
          activeAddons: []
        }
      }
    ]));

    localStorage.setItem('habino_current_user', JSON.stringify({
      id: userId,
      fullName: 'کاربر آزمایشی E2E',
      email: 'owner-e2e@habino.local',
      role,
      tenantId,
      permissions: role === 'tenant_cashier'
        ? ['accounting:manage_invoices', 'accounting:manage_checks']
        : role === 'tenant_inventory'
          ? ['inventory:manage_stock']
          : role === 'tenant_auditor'
            ? ['accounting:view_reports', 'accounting:view_profit', 'accounting:access_ledger']
          : [
        'tenant:manage_users',
        'tenant:manage_settings',
        'tenant:manage_license',
        'accounting:access_ledger',
        'accounting:manage_invoices',
        'accounting:manage_checks',
        'accounting:manage_installments',
        'accounting:view_reports',
        'accounting:view_profit',
        'inventory:manage_stock'
      ],
      permissionsCustomized: true,
      themePreset: 'turquoise-gold',
      themeMode: 'light'
    }));

    localStorage.setItem('habino_clients', JSON.stringify([
      {
        id: 'e2e-client-1',
        tenantId,
        name: 'شرکت مشتری آزمایشی',
        phone: '09120000001',
        type: 'corporate',
        balance: 0,
        isActive: true
      }
    ]));

    localStorage.setItem('habino_inventory', JSON.stringify([
      {
        id: 'e2e-item-1',
        tenantId,
        name: 'کالای تست E2E',
        code: 'E2E-100',
        unit: 'عدد',
        buyPrice: 300_000,
        sellPrice: 500_000,
        stock: 25,
        type: 'good'
      }
    ]));

    localStorage.setItem('habino_banks', JSON.stringify([
      {
        id: 'e2e-bank-1',
        tenantId,
        bankName: 'بانک ملت مرکزی',
        accountNumber: '1234567890',
        accountCode: '1010201',
        accountType: 'bank',
        balance: 50_000_000
      },
      {
        id: 'e2e-cash-1',
        tenantId,
        bankName: 'صندوق اصلی',
        accountCode: '1010101',
        accountType: 'cash',
        balance: 10_000_000
      }
    ]));

    localStorage.setItem('habino_invoices', JSON.stringify([
      {
        id: 'e2e-inv-101',
        tenantId,
        invoiceNumber: '101',
        clientId: 'e2e-client-1',
        clientName: 'شرکت مشتری آزمایشی',
        type: 'sale',
        status: 'pending',
        template: 'modern',
        date: '1405/01/15',
        items: [
          {
            id: 'e2e-inv-row-1',
            itemId: 'e2e-item-1',
            description: 'کالای تست E2E',
            quantity: 2,
            unitPrice: 5_000_000,
            discount: 0,
            taxRate: 0,
            total: 10_000_000
          }
        ],
        subtotal: 10_000_000,
        totalDiscount: 0,
        totalTax: 0,
        grandTotal: 10_000_000,
        amountPaid: 0,
        remainingAmount: 10_000_000,
        created_at: nowIso
      }
    ]));
    const currentBanks = JSON.parse(localStorage.getItem('habino_banks') || '[]');
    const currentClients = JSON.parse(localStorage.getItem('habino_clients') || '[]');
    const currentInvoices = JSON.parse(localStorage.getItem('habino_invoices') || '[]');
    const currentTransactions = JSON.parse(localStorage.getItem('habino_transactions') || '[]');
    const currentInstallments = JSON.parse(localStorage.getItem('habino_installments') || '[]');
    const currentEntries = JSON.parse(localStorage.getItem('habino_entries') || '[]');
    const scenarioCollections: Array<[string, { id?: string }[]]> = [
      ['habino_banks', [scenario.bank]],
      ['habino_clients', [scenario.client]],
      ['habino_invoices', scenario.invoices],
      ['habino_transactions', scenario.transactions],
      ['habino_installments', scenario.installments],
      ['habino_entries', scenario.entries]
    ];
    const currentCollections = [
      currentBanks,
      currentClients,
      currentInvoices,
      currentTransactions,
      currentInstallments,
      currentEntries
    ];
    for (let index = 0; index < scenarioCollections.length; index += 1) {
      const [key, rows] = scenarioCollections[index];
      const current = currentCollections[index];
      for (const row of rows) {
        let alreadyPresent = false;
        for (const existing of current) {
          if (existing.id === row.id) {
            alreadyPresent = true;
            break;
          }
        }
        if (!alreadyPresent) current.push(row);
      }
      localStorage.setItem(key, JSON.stringify(current));
    }
  }, { scenario: installmentScenario, role });
  return installmentScenario;
};

const parseRgb = (color: string): [number, number, number] => {
  const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return [0, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

const luminance = ([r, g, b]: [number, number, number]): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

const contrastRatio = (foreground: [number, number, number], background: [number, number, number]): number => {
  const toLinear = (value: number) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const relativeLuminance = (color: [number, number, number]) =>
    0.2126 * toLinear(color[0]) + 0.7152 * toLinear(color[1]) + 0.0722 * toLinear(color[2]);
  const light = relativeLuminance(foreground);
  const dark = relativeLuminance(background);
  return (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
};

async function run() {
  buildProductionArtifacts();
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = await startTestServer(port);
  let browser: Browser | null = null;

  try {
    const executablePath = resolveChromiumExecutablePath();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage']
    });

    const pageErrors: string[] = [];

    // 1. Landing Copy Honesty Check
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      page.on('pageerror', err => pageErrors.push(`landing: ${err.message}`));
      page.on('console', message => {
        if (message.type() === 'error') console.error(`[E2E landing console] ${message.text()}`);
      });
      const response = await page.goto(`${baseUrl}/?view=landing`, { waitUntil: 'networkidle' });
      assert.ok(response?.ok(), `Landing page request failed with status ${response?.status()}`);
      const landingText = await page.locator('body').innerText();
      assert.doesNotMatch(landingText, /داروخانه/);
      assert.match(landingText, /فروشگاه‌های عمومی/, `Landing page did not render expected content: ${pageErrors.join(' | ')}`);
      const axe = await new AxeBuilder({ page }).analyze();
      const serious = axe.violations.filter(v => v.impact === 'critical' || v.impact === 'serious');
      assert.equal(serious.length, 0, `Axe critical/serious violations (landing): ${serious.map(v => `${v.id}:${v.nodes.length}`).join(', ')}`);
      const landingLayout = await page.evaluate(async () => {
        await document.fonts.ready;
        return {
          dir: document.documentElement.getAttribute('dir') || getComputedStyle(document.documentElement).direction,
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          hasVazirmatn: Array.from(document.fonts).some(f => f.family.toLowerCase().includes('vazirmatn') && f.status === 'loaded')
        };
      });
      assert.equal(landingLayout.dir, 'rtl', 'Landing page must remain RTL');
      assert.equal(landingLayout.overflowX, false, 'Landing page must have zero horizontal overflow on desktop');
      await context.close();
      console.log(`✓ 1. Landing copy, RTL, zero-overflow, and Axe passed (Vazirmatn loaded: ${landingLayout.hasVazirmatn})`);
    }

    // 2. Dashboard financial visibility: operational roles must not see protected financial summaries.
    {
      for (const role of ['tenant_cashier', 'tenant_inventory', 'tenant_auditor'] as const) {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        await seedTenantWorkspaceStorage(page, role);
        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.waitForSelector('#dashboard-title', { timeout: 15_000 });

        const dashboardText = await page.locator('main').innerText();
        if (role === 'tenant_cashier') {
          assert.doesNotMatch(dashboardText, /بهای تمام‌شده فروش|سود خالص دوره|موجودی صندوق و بانک‌ها/);
          assert.match(dashboardText, /فروش دوره/);
          assert.match(dashboardText, /فروش امروز/);
          assert.match(dashboardText, /فروش هفت روز اخیر/);
          assert.doesNotMatch(dashboardText, /سایر درآمدها/);
        }
        if (role === 'tenant_inventory') {
          assert.doesNotMatch(dashboardText, /بهای تمام‌شده فروش|سود خالص دوره|موجودی صندوق و بانک‌ها/);
          assert.ok(await page.locator('[data-dashboard-widget-id="inventory_monitor"]').count() > 0);
        }
        if (role === 'tenant_auditor') {
          assert.ok(await page.locator('[data-dashboard-widget-id="audit_monitor"]').count() > 0);
        }
        if (role === 'tenant_auditor') {
          assert.ok(
            await page.locator('#monthly-analytics-preview-widget').count() > 0,
            'tenant_auditor must see the authorized financial analytics preview'
          );
        } else {
          assert.equal(
            await page.locator('#monthly-analytics-preview-widget').count(),
            0,
            `${role} must not see the financial analytics preview`
          );
        }
        const roleNavigationText = await page.locator('#accounting-sidebar-nav').innerText();
        if (role === 'tenant_cashier') {
          assert.doesNotMatch(roleNavigationText, /انبار|حساب‌های بانکی|بانک‌ها/);
        } else if (role === 'tenant_inventory') {
          assert.doesNotMatch(roleNavigationText, /فاکتورها|بانک‌ها|صورت سود و زیان/);
        }
        await context.close();
      }
      // Run Axe accessibility & overflow checks on owner Dashboard in light and dark themes
      {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        await seedTenantWorkspaceStorage(page, 'tenant_owner');
        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.waitForSelector('#dashboard-title', { timeout: 15_000 });
        for (const theme of ['light', 'dark'] as const) {
          await page.evaluate((t) => {
            localStorage.setItem('habino_desktop_theme', t);
            document.documentElement.classList.toggle('dark', t === 'dark');
            window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: t }));
          }, theme);
          await page.waitForTimeout(200);
          const layout = await page.evaluate(() => ({
            dir: document.documentElement.getAttribute('dir') || getComputedStyle(document.documentElement).direction,
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth
          }));
          assert.equal(layout.dir, 'rtl', `Owner dashboard (${theme}) must remain RTL`);
          assert.ok(
            layout.scrollWidth <= layout.clientWidth + 1,
            `Owner dashboard (${theme}) overflowed horizontally (${layout.scrollWidth} > ${layout.clientWidth})`
          );
          const axeDash = await new AxeBuilder({ page }).analyze();
          const seriousDash = axeDash.violations.filter(v => v.impact === 'critical' || v.impact === 'serious');
          if (seriousDash.length > 0) {
            for (const v of seriousDash) {
              console.warn(`[Axe dashboard:${theme}] ${v.id} (${v.impact}, ${v.nodes.length}):`);
              for (const n of v.nodes.slice(0, 6)) {
                console.warn(`  - ${n.target.join(' ')} | ${n.html.slice(0, 120)}`);
              }
            }
          }
          assert.equal(
            seriousDash.length,
            0,
            `Axe critical/serious violations on owner dashboard (${theme}): ${seriousDash.map(v => `${v.id}:${v.nodes.length}`).join(', ')}`
          );
        }
        await context.close();
      }
      console.log('✓ 2. Role dashboards hide protected summaries and pass Axe/RTL/overflow in light & dark themes');
    }

    // 3. Dashboard preferences persist per user and never expose unavailable widgets.
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await seedTenantWorkspaceStorage(page);
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.waitForSelector('#dashboard-title', { timeout: 15_000 });
      await page.locator('#customize-dashboard-btn').click();
      const summarySetting = page.locator('[data-dashboard-widget-setting="role_summary"] input[type="checkbox"]');
      await summarySetting.uncheck();
      await page.locator('[aria-label="بستن شخصی‌سازی داشبورد"]').click();
      assert.equal(await page.locator('[aria-label="نمای اختصاصی نقش"]').count(), 0);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('#dashboard-title', { timeout: 15_000 });
      assert.equal(await page.locator('[aria-label="نمای اختصاصی نقش"]').count(), 0, 'Personal dashboard layout must persist across reloads');
      await context.close();
      console.log('✓ 3. Dashboard widget visibility persists for the user');
    }

    // 4. Desktop E2E: Single Scroll, Frequent Tools (Pin/Persist/Alt+1), Enter Nav, Thermal 80/58mm + 2nd Print, Isolation
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      page.on('pageerror', err => pageErrors.push(`desktop: ${err.message}`));
      page.on('console', message => {
        if (message.type() === 'error') console.error(`[E2E desktop console] ${message.text()}`);
      });
      const installmentScenario = await seedTenantWorkspaceStorage(page);
      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      await page.waitForSelector('#dashboard-title', { timeout: 15_000 }).catch(async error => {
        const diagnostics = await page.evaluate(() => ({
          bodyText: document.body.innerText.slice(0, 1000),
          seeded: window.sessionStorage.getItem('habino_e2e_seeded'),
          tenant: window.localStorage.getItem('habino_current_user'),
          banks: window.localStorage.getItem('habino_banks')
        }));
        throw new Error(`Tenant dashboard did not load: ${JSON.stringify(diagnostics)}; ${String(error)}`);
      });
      assert.equal(await page.locator('#admin-sidebar-navigation').count(), 0, 'Tenant workspace must not expose platform admin navigation');
      assert.equal(await page.locator('[aria-label="صفحه معرفی و تعرفه‌ها"]').count(), 0, 'Signed-in tenant must not get a landing/pricing link in the header');
      assert.equal(await page.locator('#accounting-sidebar-nav').getByText('صفحه معرفی و تعرفه‌ها').count(), 0, 'Signed-in tenant sidebar must not link to the landing/pricing page');
      const tenantNavigationText = await page.locator('#accounting-sidebar-nav').innerText();
      assert.doesNotMatch(tenantNavigationText, /ممیزی ۱۰۰ سناریو|آزمون آمادگی انتشار|تست استرس|ایزولاسیون RLS|عیب‌یاب زنده|رودمپ و تصمیمات|پروتکل هویت دیجیتال DID|وب‌سرویس و وب‌هوک/);
      assert.equal(await page.locator('#accounting-sidebar-nav [data-studios-toggle]').count(), 0, 'Studios navigation must not use a downward accordion');

      const desktopScrollStyles = await page.evaluate(() => ({
        htmlDirection: getComputedStyle(document.documentElement).direction,
        bodyDirection: getComputedStyle(document.body).direction,
        mainOverflowY: getComputedStyle(document.querySelector('main')!).overflowY,
        asideOverflowY: getComputedStyle(document.querySelector('aside')!).overflowY,
        navOverflowY: getComputedStyle(document.querySelector('#accounting-sidebar-nav')!).overflowY
      }));
      assert.deepEqual(desktopScrollStyles, {
        htmlDirection: 'ltr',
        bodyDirection: 'rtl',
        mainOverflowY: 'visible',
        asideOverflowY: 'visible',
        navOverflowY: 'visible'
      }, `Desktop workspace must use one document scroll with RTL content and a right-side browser scrollbar: ${JSON.stringify(desktopScrollStyles)}`);

      const logoImage = page.locator('img[alt="لوگوی هابینو"]').first();
      await logoImage.waitFor();
      assert.ok(await logoImage.evaluate(img => (img as HTMLImageElement).naturalWidth > 0), 'Habino logo image must load in the production build');
      const lightLogoSrc = await logoImage.getAttribute('src');
      assert.ok(lightLogoSrc, 'Habino logo must have a production asset source');
      const logoResponse = await page.request.get(new URL(lightLogoSrc, baseUrl).toString());
      assert.ok(logoResponse.ok(), `Habino logo asset must not return 404 (status ${logoResponse.status()})`);
      assert.equal(await logoImage.isVisible(), true, 'Light logo must be visible in the light theme');

      // Verify "ابزارهای پرکاربرد من" bar & zero "گلچین"
      const bodyText = await page.locator('body').innerText();
      assert.match(bodyText, /ابزارهای پرکاربرد من/);
      assert.doesNotMatch(bodyText, /گلچین/);
      assert.equal(await page.locator('#frequent-tools-bar [data-frequent-tool-btn]').count(), 6);
      assert.equal(await page.locator('#sidebar-frequent-tools').count(), 0, 'Frequent tools must not appear in sidebar navigation');
      assert.equal(await page.locator('#accounting-sidebar-nav [data-sidebar-pin]').count(), 0, 'Sidebar navigation must not expose pin controls');
      const workspaceNavItem = page.locator('#accounting-sidebar-nav [data-accounting-nav]').first();
      await workspaceNavItem.hover();
      const lightHoverColors = await workspaceNavItem.evaluate(element => {
        const style = getComputedStyle(element);
        return { foreground: style.color, background: style.backgroundColor };
      });
      assert.ok(
        contrastRatio(parseRgb(lightHoverColors.foreground), parseRgb(lightHoverColors.background)) >= 4.5,
        `Workspace navigation hover must meet WCAG AA contrast in light mode: ${JSON.stringify(lightHoverColors)}`
      );

      // Test max-6 cap and pin persistence across reload
      await page.click('#customize-frequent-tools-btn');
      await page.waitForSelector('#frequent-tools-customizer');
      await page.click('[data-frequent-toggle="inventory"]'); // 7th while 6 active -> limit warning
      await page.waitForSelector('#frequent-tools-customizer [role="status"]');
      await page.click('[data-frequent-toggle="ledger"]'); // unpin 1
      await page.click('[data-frequent-toggle="inventory"]'); // pin inventory
      const scenarioBankPersistedBeforeReload = await page.evaluate(
        bankId => JSON.parse(window.localStorage.getItem('habino_banks') || '[]')
          .some((bank: { id?: string }) => bank.id === bankId),
        installmentScenario.bank.id
      );
      assert.ok(
        scenarioBankPersistedBeforeReload,
        `Installment test bank must be seeded before reload; browser errors: ${pageErrors.join(' | ')}`
      );
      await page.evaluate(() => window.sessionStorage.removeItem('habino_e2e_seeded'));
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('#frequent-tools-bar');
      assert.equal(
        await page.locator('#frequent-tools-bar [data-frequent-tool-btn="inventory"]').count(),
        1,
        'Pinned frequent tool must persist after reload'
      );
      assert.equal(
        await page.locator('#sidebar-frequent-tools').count(),
        0,
        'Frequent tools must remain exclusive to the Dashboard after reload'
      );

      // Welcome guide must fit without its own vertical scroll at standard desktop resolution.
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.click('#workflow-guide-btn');
      const welcomeDialog = page.locator('[role="dialog"]').last();
      await welcomeDialog.waitFor();
      const welcomeCard = welcomeDialog.locator('> div').first();
      const welcomeFit = await welcomeCard.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
          overflowY: style.overflowY
        };
      });
      assert.ok(
        welcomeFit.top >= 0 && welcomeFit.bottom <= 768 &&
          welcomeFit.scrollHeight <= welcomeFit.clientHeight + 1 &&
          !['auto', 'scroll'].includes(welcomeFit.overflowY),
        `Welcome guide must fit the 1366×768 viewport without vertical scrolling: ${JSON.stringify(welcomeFit)}`
      );
      const welcomeColors = await welcomeCard.evaluate(el => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, fg: s.color };
      });
      assert.ok(luminance(parseRgb(welcomeColors.bg)) > 190, `Welcome modal light bg too dark: ${welcomeColors.bg}`);
      assert.ok(luminance(parseRgb(welcomeColors.fg)) < 90, `Welcome modal light text too faint: ${welcomeColors.fg}`);
      await welcomeDialog.locator('button[aria-label="بستن"]').click();
      await page.setViewportSize({ width: 1440, height: 900 });

      const invoiceNavItem = page.locator('#accounting-sidebar-nav [data-accounting-nav]').filter({ hasText: 'صدور فاکتور' });
      await invoiceNavItem.click();
      await page.waitForSelector('#invoices-module');
      const invoiceFilterSize = await page.locator('[data-invoice-type-filters="true"]').evaluate(element => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        overflowX: getComputedStyle(element).overflowX
      }));
      assert.ok(invoiceFilterSize.scrollWidth <= invoiceFilterSize.clientWidth + 1, `Invoice filter tabs must fit without horizontal scrolling: ${JSON.stringify(invoiceFilterSize)}`);
      assert.notEqual(invoiceFilterSize.overflowX, 'auto', 'Invoice filter tabs must not use horizontal overflow');

      // Alt+N is the dedicated shortcut for opening the new invoice form.
      await page.keyboard.press('Alt+n');
      await page.waitForSelector('form[data-enter-nav="true"] [data-invoice-row-desc="0"]', { timeout: 10_000 });
      assert.equal(await page.getByText('الگوی صنف').count(), 0, 'Invoice form must not expose a manual guild selector');

      // Test Space key preserves typing spaces in Persian text & Enter navigates forward + adds row
      const row0Desc = page.locator('[data-invoice-row-desc="0"]');
      await row0Desc.click();
      await page.keyboard.type('کالای تست یک');
      assert.equal(await row0Desc.inputValue(), 'کالای تست یک', 'Space key must never skip or get hijacked inside text inputs');

      await page.keyboard.press('Enter'); // moves to row 0 qty
      const row0Qty = page.locator('input[aria-label="تعداد کالای تست یک"]');
      assert.equal(await row0Qty.evaluate(el => el === document.activeElement), true, 'Enter from description must focus qty');
      await page.keyboard.press('Enter'); // moves to row 0 unitPrice

      const row0Price = page.locator('form[data-enter-nav="true"] input[placeholder="قیمت واحد"]').first();
      assert.equal(await row0Price.evaluate(el => el === document.activeElement), true, 'Enter from qty must focus unitPrice');
      await page.keyboard.type('250000');
      await page.keyboard.press('Enter'); // adds row 1 and moves focus to [data-invoice-row-desc="1"]
      await page.waitForSelector('[data-invoice-row-desc="1"]');
      assert.equal(
        await page.locator('[data-invoice-row-desc="1"]').evaluate(el => el === document.activeElement),
        true,
        'Enter on last filled row unitPrice must add and focus next row description'
      );

      // Verify zero horizontal scroll on initial compact invoice form & add up to 15 rows for multi-row vertical scroll
      const invoiceForm = page.locator('form[data-enter-nav="true"]').last();
      const initialDims = await invoiceForm.evaluate(el => ({
        sw: el.scrollWidth,
        cw: el.clientWidth
      }));
      assert.ok(initialDims.sw <= initialDims.cw + 1, `Invoice form must have zero horizontal scroll (got ${initialDims.sw} > ${initialDims.cw})`);

      const addRowBtn = invoiceForm.locator('button:has-text("+ افزودن سطر جدید")');
      for (let i = 0; i < 13; i++) {
        await addRowBtn.click();
      }
      await page.waitForSelector('[data-invoice-row-desc="14"]');
      const multiRowDims = await invoiceForm.evaluate(el => ({
        sw: el.scrollWidth,
        cw: el.clientWidth,
        sh: el.scrollHeight,
        ch: el.clientHeight
      }));
      assert.ok(multiRowDims.sw <= multiRowDims.cw + 1, `15-row invoice form must not overflow horizontally (got ${multiRowDims.sw} > ${multiRowDims.cw})`);
      assert.ok(multiRowDims.sh > multiRowDims.ch, '15-row invoice form must scroll vertically inside a single form container');

      await page.click('button[aria-label="بستن فرم فاکتور"]');

      // Dark mode + Theme Preset + Invoice White Isolation + Thermal 80mm/58mm + 2nd Print + Print Overlay Isolation
      await page.evaluate(() => {
        localStorage.setItem('habino_desktop_theme', 'dark');
        localStorage.setItem('habino_theme_preset', 'midnight-amber');
        window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: 'dark' }));
      });
      await page.waitForFunction(() => document.documentElement.classList.contains('dark'));
      await page.waitForFunction((previousSrc) => {
        const currentLogo = document.querySelector<HTMLImageElement>('img[alt="لوگوی هابینو"]');
        return Boolean(currentLogo?.src && currentLogo.src !== previousSrc && currentLogo.naturalWidth > 0);
      }, lightLogoSrc);
      const darkLogoSrc = await logoImage.getAttribute('src');
      assert.notEqual(darkLogoSrc, lightLogoSrc, 'Dark theme must select its matching Habino logo asset');
      await workspaceNavItem.hover();
      const darkHoverColors = await workspaceNavItem.evaluate(element => {
        const style = getComputedStyle(element);
        return { foreground: style.color, background: style.backgroundColor };
      });
      assert.ok(
        contrastRatio(parseRgb(darkHoverColors.foreground), parseRgb(darkHoverColors.background)) >= 4.5,
        `Workspace navigation hover must meet WCAG AA contrast in dark mode: ${JSON.stringify(darkHoverColors)}`
      );

      // Preview invoice #101
      await page.locator('button[title*="پیش‌نمایش"], button:has-text("مشاهده")').first().click();
      await page.waitForSelector('#printable-invoice', { timeout: 10_000 });

      const invoiceBox = await page.locator('#printable-invoice').boundingBox();
      assert.ok(invoiceBox && invoiceBox.y >= 0 && invoiceBox.height > 200, 'Invoice preview must render cleanly in viewport');
      const invoiceBg = await page.locator('#printable-invoice').evaluate(el => getComputedStyle(el).backgroundColor);
      assert.equal(invoiceBg, 'rgb(255, 255, 255)', 'Printable invoice paper must stay pure white even in dark mode');
      const invoiceText = await page.locator('#printable-invoice').innerText();
      assert.doesNotMatch(invoiceText, /سند مالی/, 'Standard non-paid invoice must not display redundant سند مالی ribbon');

      // Verify @media print isolation: modal portal hidden and elementFromPoint hits #habino-invoice-print-portal (no white overlay!)
      await page.evaluate(() => {
        (window as any).__e2ePrintTriggered = false;
        window.print = () => {
          (window as any).__e2ePrintTriggered = true;
        };
      });
      await page.getByRole('button', { name: 'چاپ', exact: true }).click();
      await page.waitForFunction(() => (window as any).__e2ePrintTriggered === true, null, { timeout: 5_000 });
      await page.emulateMedia({ media: 'print' });
      const printIsolation = await page.evaluate(() => {
        const portal = document.getElementById('habino-invoice-print-portal');
        const printable = portal?.querySelector('#printable-invoice') as HTMLElement | null;
        const modalPortal = document.querySelector('[data-habino-modal-portal="true"]') as HTMLElement | null;
        if (!portal || !printable) return { ok: false, reason: 'missing print portal' };
        const rect = printable.getBoundingClientRect();
        const cx = rect.left + Math.min(rect.width / 2, 120);
        const cy = rect.top + Math.min(rect.height / 2, 120);
        const topEl = document.elementFromPoint(cx, cy);
        return {
          ok: Boolean(topEl && portal.contains(topEl)),
          modalDisplay: modalPortal ? getComputedStyle(modalPortal).display : 'none',
          portalVisibility: getComputedStyle(portal).visibility,
          topTag: topEl?.tagName || 'none',
          rectW: rect.width,
          rectH: rect.height
        };
      });
      await page.emulateMedia({ media: 'screen' });
      assert.equal(printIsolation.ok, true, `Print view must not be obscured by white modal overlay: ${JSON.stringify(printIsolation)}`);
      assert.equal(printIsolation.modalDisplay, 'none', 'Modal portal backdrop must be display:none during @media print');

      // Real PDF generation & screenshot checks for A4, A5, and Thermal 80mm
      const printArtifactsDir = path.join(ROOT, 'artifacts', 'qa-print');
      fs.mkdirSync(printArtifactsDir, { recursive: true });
      const verifyPdfAndCapture = async (
        formatKey: 'a4' | 'a5_portrait' | 'thermal_80',
        pdfOptions: Parameters<Page['pdf']>[0],
        maxPages: number
      ) => {
        await page.selectOption('#invoice-paper-format-select', formatKey);
        await page.waitForTimeout(120);
        await page.emulateMedia({ media: 'print' });
        const printChecks = await page.evaluate(() => {
          const printable = document.querySelector('#printable-invoice') as HTMLElement | null;
          if (!printable) return { exists: false, dir: '', overflow: true, lowContrastCells: [] as string[] };
          const table = printable.querySelector('table');
          const lowContrastCells: string[] = [];
          for (const td of Array.from(printable.querySelectorAll('table tbody td')) as HTMLElement[]) {
            const text = (td.innerText || '').trim();
            if (!text) continue;
            const fgMatch = getComputedStyle(td).color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            if (!fgMatch) continue;
            const foreground: [number, number, number] = [Number(fgMatch[1]), Number(fgMatch[2]), Number(fgMatch[3])];
            let background: [number, number, number] = [255, 255, 255];
            let current: HTMLElement | null = td;
            while (current) {
              const bgMatch = getComputedStyle(current).backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
              if (bgMatch && (bgMatch[4] === undefined || Number(bgMatch[4]) > 0.5)) {
                background = [Number(bgMatch[1]), Number(bgMatch[2]), Number(bgMatch[3])];
                break;
              }
              current = current.parentElement;
            }
            const weights = [0.2126, 0.7152, 0.0722];
            let foregroundLuminance = 0;
            let backgroundLuminance = 0;
            for (let channel = 0; channel < 3; channel += 1) {
              let foregroundLinear = foreground[channel] / 255;
              foregroundLinear = foregroundLinear <= 0.04045
                ? foregroundLinear / 12.92
                : ((foregroundLinear + 0.055) / 1.055) ** 2.4;
              let backgroundLinear = background[channel] / 255;
              backgroundLinear = backgroundLinear <= 0.04045
                ? backgroundLinear / 12.92
                : ((backgroundLinear + 0.055) / 1.055) ** 2.4;
              foregroundLuminance += foregroundLinear * weights[channel];
              backgroundLuminance += backgroundLinear * weights[channel];
            }
            const contrast = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
              / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
            if (contrast < 3.0) {
              lowContrastCells.push(`"${text.slice(0, 24)}" fg=rgb(${foreground.join(',')}) bg=rgb(${background.join(',')}) ratio=${contrast.toFixed(2)}`);
            }
          }
          return {
            exists: true,
            dir: getComputedStyle(printable).direction,
            overflow: table ? table.scrollWidth > printable.clientWidth + 4 : printable.scrollWidth > printable.clientWidth + 4,
            lowContrastCells
          };
        });
        assert.equal(printChecks.exists, true, `Missing #printable-invoice for ${formatKey}`);
        assert.equal(printChecks.dir, 'rtl', `Print invoice (${formatKey}) must be RTL`);
        assert.deepEqual(
          printChecks.lowContrastCells,
          [],
          `Low-contrast / invisible table cells detected in dark-mode invoice (${formatKey}): ${printChecks.lowContrastCells.join(' | ')}`
        );
        const pdfBuf = await page.pdf({ printBackground: true, ...pdfOptions });
        assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-', `${formatKey} output must be a valid PDF`);
        assert.ok(pdfBuf.length > 1000, `${formatKey} PDF must not be empty (${pdfBuf.length} bytes)`);
        const pageMatches = pdfBuf.toString('latin1').match(/\/Type\s*\/Page\b/g) || [];
        assert.ok(
          pageMatches.length >= 1 && pageMatches.length <= maxPages,
          `${formatKey} PDF page count ${pageMatches.length} out of expected range [1..${maxPages}]`
        );
        fs.writeFileSync(path.join(printArtifactsDir, `invoice-${formatKey}.pdf`), pdfBuf);
        await page.screenshot({ path: path.join(printArtifactsDir, `invoice-${formatKey}.png`), fullPage: false });
        await page.emulateMedia({ media: 'screen' });
        assert.equal(printChecks.overflow, false, `Print table overflow detected in ${formatKey} layout`);
      };
      await verifyPdfAndCapture('a4', { format: 'A4' }, 2);
      await verifyPdfAndCapture('a5_portrait', { format: 'A5' }, 3);
      await verifyPdfAndCapture('thermal_80', { width: '80mm', height: '240mm' }, 2);

      // Switch to Thermal 80mm
      await page.selectOption('#invoice-paper-format-select', 'thermal_80');
      const width80 = await page.locator('#printable-invoice.paper-thermal_80').evaluate(el => el.style.width);
      assert.equal(width80, '302px');

      // Switch to Thermal 58mm
      await page.selectOption('#invoice-paper-format-select', 'thermal_58');
      const width58 = await page.locator('#printable-invoice.paper-thermal_58').evaluate(el => el.style.width);
      assert.equal(width58, '220px');

      // Switch back to A4, click Second Thermal Print, verify print portal + body classes + @page rule
      await page.selectOption('#invoice-paper-format-select', 'a4');
      await page.evaluate(() => {
        (window as any).__e2ePrintLog = [];
        window.print = () => {
          (window as any).__e2ePrintLog.push({
            hasActive: document.body.classList.contains('habino-print-active'),
            hasThermal80: document.body.classList.contains('habino-print-thermal-80'),
            portalHtml: document.getElementById('habino-invoice-print-portal')?.innerHTML.includes('paper-thermal_80') || false,
            pageStyle: document.getElementById('habino-dynamic-thermal-page-style')?.textContent || ''
          });
        };
      });
      await page.click('#print-second-thermal-btn');
      await page.waitForFunction(() => ((window as any).__e2ePrintLog?.length || 0) > 0, null, { timeout: 5_000 });
      const printLog = await page.evaluate(() => (window as any).__e2ePrintLog[0]);
      assert.equal(printLog.hasActive, true);
      assert.equal(printLog.hasThermal80, true);
      assert.equal(printLog.portalHtml, true);
      assert.match(printLog.pageStyle, /80mm auto/);

      await page.click('button[aria-label="بستن پیش‌نمایش"]');

      // Desktop flyouts: forward opening, keyboard/backdrop return, selection collapse, and scroll reset
      await page.evaluate(() => {
        localStorage.setItem('habino_desktop_theme', 'light');
        window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: 'light' }));
      });
      const reportsFlyoutBtn = page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="reports"]');
      await reportsFlyoutBtn.hover();
      const reportsFlyout = page.locator('[data-sidebar-flyout="reports"]');
      await reportsFlyout.waitFor();
      await reportsFlyout.hover();
      await page.waitForTimeout(180);
      assert.equal(await reportsFlyout.count(), 1, 'Moving from the parent into its flyout must cancel hover-intent closing');
      await page.locator('main').hover({ position: { x: 30, y: 30 } });
      await page.waitForTimeout(180);
      assert.equal(await page.locator('[data-sidebar-flyout="reports"]').count(), 0, 'Leaving both the parent and flyout must auto-close the pane');

      await reportsFlyoutBtn.click();
      await reportsFlyout.waitFor();
      const reportsFlyoutPlacement = await Promise.all([
        reportsFlyout.boundingBox(),
        reportsFlyoutBtn.boundingBox()
      ]);
      assert.ok(
        reportsFlyoutPlacement[0] && reportsFlyoutPlacement[1] &&
          reportsFlyoutPlacement[0].x + reportsFlyoutPlacement[0].width <= reportsFlyoutPlacement[1].x,
        'Reports flyout must open forward into the workspace to the left of the RTL sidebar'
      );
      assert.equal(await reportsFlyout.locator('[data-sidebar-flyout-back]').count(), 0, 'Flyouts must not expose a back button');

      await reportsFlyoutBtn.click();
      await page.waitForSelector('[data-sidebar-flyout="reports"]');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('[data-sidebar-flyout="reports"]').count(), 0, 'Escape must collapse the desktop flyout');

      await reportsFlyoutBtn.click();
      await page.waitForSelector('[data-sidebar-flyout="reports"]');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('[data-sidebar-flyout="reports"]').count(), 0, 'ArrowRight must return from the desktop flyout');

      await reportsFlyoutBtn.click();
      await page.waitForSelector('[data-sidebar-flyout="reports"]');
      await page.click('#tab-btn-trial-balance');
      assert.equal(await page.locator('[data-sidebar-flyout]').count(), 0, 'Selecting a report must collapse the flyout');
      assert.equal(await page.locator('main #tab-btn-pnl').count(), 0, 'Reports inner tab strip must stay hidden when driven from the sidebar flyout');

      const autoCollapseSidebar = page.locator('aside[aria-label="منوی ناوبری حسابداری"]');
      const sidebarLockToggle = page.locator('[data-sidebar-lock-toggle]');
      const wasSidebarLocked = (await sidebarLockToggle.getAttribute('aria-label')) === 'آزادسازی و جمع‌شدن خودکار منو';
      if (wasSidebarLocked) await sidebarLockToggle.click();
      await page.locator('main').hover({ position: { x: 30, y: 30 } });
      await autoCollapseSidebar.hover({ position: { x: 30, y: 120 } });
      await page.waitForFunction(
        () => document.querySelector<HTMLElement>('aside[aria-label="منوی ناوبری حسابداری"]')?.dataset.sidebarCollapsed === 'false',
        null,
        { timeout: 1_000 }
      );
      await page.locator('main').hover({ position: { x: 30, y: 30 } });
      await page.waitForFunction(
        () => document.querySelector<HTMLElement>('aside[aria-label="منوی ناوبری حسابداری"]')?.dataset.sidebarCollapsed === 'true',
        null,
        { timeout: 100 }
      );
      if (wasSidebarLocked) {
        await autoCollapseSidebar.hover({ position: { x: 30, y: 120 } });
        await sidebarLockToggle.click();
      }

      const studiosFlyoutBtn = page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="studios"]');
      if (await studiosFlyoutBtn.count()) {
        await studiosFlyoutBtn.hover();
        const studiosFlyout = page.locator('[data-sidebar-flyout="studios"]');
        await studiosFlyout.waitFor();
        assert.equal(await studiosFlyout.locator('[data-sidebar-flyout-back]').count(), 0, 'Studios flyout must not expose a back button');
        assert.doesNotMatch(await studiosFlyout.innerText(), /ممیزی|آمادگی انتشار|تست استرس|ایزولاسیون|عیب‌یاب|رودمپ|پروتکل DID|وب‌سرویس/);
        await page.locator('main').hover({ position: { x: 30, y: 30 } });
        await page.waitForTimeout(180);
        assert.equal(await page.locator('[data-sidebar-flyout="studios"]').count(), 0, 'Leaving the studios flyout must close it');
      }

      const settingsFlyoutBtn = page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="settings"]');
      await settingsFlyoutBtn.click();
      await page.waitForSelector('[data-sidebar-flyout="settings"]');
      await page.locator('main').click({ position: { x: 10, y: 10 } });
      assert.equal(await page.locator('[data-sidebar-flyout="settings"]').count(), 0, 'Clicking outside must collapse the settings flyout');

      await settingsFlyoutBtn.click();
      await page.waitForSelector('[data-sidebar-flyout="settings"]');
      await page.click('[data-sidebar-flyout="settings"] [data-settings-subtab="business"]');
      await page.waitForSelector('#habino-theme-preset-select');
      await page.waitForSelector('#habino-theme-mode-select');
      assert.equal(await page.locator('[data-sidebar-flyout]').count(), 0, 'Selecting a settings item must collapse the flyout');
      assert.equal(await page.locator('main [role="tablist"]').count(), 0, 'Settings inner horizontal tablist must stay hidden when driven from the sidebar flyout');

      await reportsFlyoutBtn.click();
      await page.waitForSelector('[data-sidebar-flyout="reports"]');
      await page.locator('[data-sidebar-flyout="reports"] button').filter({ hasText: 'گزارش تفصیلی اقساط' }).click();
      await page.waitForSelector('[aria-label="گزارش تفصیلی اقساط"]');
      assert.equal(await page.locator('[data-sidebar-flyout]').count(), 0, 'Selecting the installment report must close the report flyout');

      const ledgerFlyoutBtn = page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="ledger"]');
      await ledgerFlyoutBtn.click();
      const ledgerFlyout = page.locator('[data-sidebar-flyout="ledger"]');
      await ledgerFlyout.waitFor();
      await ledgerFlyout.getByRole('menuitem', { name: 'داشبورد و میانبرهای مالی' }).click();
      await page.waitForSelector('#ledger-hub');
      assert.equal(await page.locator('[id^="ledger-tab-"]').count(), 0, 'Hub must not render the legacy 9-tab horizontal bar');

      await page.locator('#ledger-hub-card-chart').click();
      await page.waitForSelector('#chart-of-accounts-tree');
      assert.equal(await page.locator('#ledger-hub').count(), 0, 'Opening Chart of Accounts must isolate it from the hub');
      assert.equal(await page.locator('#create-journal-entry-btn').count(), 0, 'Spoke view must not repeat the global manual journal button');
      await page.getByRole('button', { name: 'بازگشت به مالی و حسابداری' }).click();
      await page.waitForSelector('#ledger-hub');

      await ledgerFlyoutBtn.click();
      await page.locator('[data-sidebar-flyout="ledger"]')
        .getByRole('menuitem', { name: 'سرفصل‌های سه‌سطحی (کدینگ حساب‌ها)' })
        .click();
      await page.waitForSelector('#chart-of-accounts-tree');

      await ledgerFlyoutBtn.click();
      await page.locator('[data-sidebar-flyout="ledger"]')
        .getByRole('menuitem', { name: 'مرور طرف‌های حساب' })
        .click();
      await page.waitForSelector('#contacts-ledger-review');

      await ledgerFlyoutBtn.click();
      await page.locator('[data-sidebar-flyout="ledger"]')
        .getByRole('menuitem', { name: 'دفتر روزنامه ترتیبی' })
        .click();
      await page.waitForSelector('#general-journal-view');

      await page.evaluate(() => {
        document.body.style.minHeight = '250vh';
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      });
      await ledgerFlyoutBtn.click();
      await page.locator('[data-sidebar-flyout="ledger"]').waitFor();
      await page.evaluate(() => window.scrollTo({ top: 1000, left: 0, behavior: 'auto' }));
      await page.locator('[data-sidebar-flyout="ledger"]')
        .getByRole('menuitem', { name: 'دفتر کل حساب‌ها' })
        .click();
      await page.waitForSelector('#general-ledger-view');
      await page.waitForFunction(() => Math.round(window.scrollY) === 0, null, { timeout: 5_000 });
      const ledgerTop = await page.locator('#general-ledger-view').evaluate(element => Math.round(element.getBoundingClientRect().top));
      assert.ok(
        ledgerTop >= 60 && ledgerTop <= 260,
        `Selecting General Ledger must start cleanly near the top without dashboard bloat (got ${ledgerTop}px)`
      );
      const ledgerScrollMetrics = await page.locator('#general-ledger-view .ledger-horizontal-scroll').evaluate(element => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        touchAction: getComputedStyle(element).touchAction
      }));
      assert.ok(
        ledgerScrollMetrics.scrollWidth > ledgerScrollMetrics.clientWidth,
        `General Ledger must expose horizontal scrolling when its columns exceed the viewport: ${JSON.stringify(ledgerScrollMetrics)}`
      );
      assert.match(ledgerScrollMetrics.touchAction, /^(?:manipulation|pan-x.*pan-y)$/);
      const ledgerScrollControl = page.locator('#ledger-horizontal-scroll-control');
      await ledgerScrollControl.waitFor({ state: 'visible' });
      assert.ok(Number(await ledgerScrollControl.getAttribute('max')) > 0, 'Visible horizontal scrollbar must reflect the table overflow range');
      await ledgerScrollControl.focus();
      await ledgerScrollControl.press('End');
      await page.waitForFunction(() => {
        const element = document.querySelector<HTMLElement>('#general-ledger-view .ledger-horizontal-scroll');
        return Boolean(element && element.scrollLeft >= element.scrollWidth - element.clientWidth - 1);
      });
      await page.evaluate(() => {
        document.body.style.minHeight = '';
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      });
      await page.setViewportSize({ width: 1366, height: 768 });
      await ledgerFlyoutBtn.click();
      await page.locator('[data-sidebar-flyout="ledger"]')
        .getByRole('menuitem', { name: 'صدور سند حسابداری دستی' })
        .click();
      const manualJournalPage = page.locator('main [aria-labelledby="manual-journal-title"]');
      await manualJournalPage.waitFor();
      assert.equal(await page.locator('#ledger-hub').count(), 0, 'Manual journal must open without hub dashboards');
      const manualJournalLayout = await manualJournalPage.evaluate(element => {
        const form = element.querySelector('form');
        return {
          dialogScrollHeight: element.scrollHeight,
          dialogClientHeight: element.clientHeight,
          formScrollHeight: form?.scrollHeight || 0,
          formClientHeight: form?.clientHeight || 0
        };
      });
      assert.ok(
        manualJournalLayout.dialogScrollHeight <= manualJournalLayout.dialogClientHeight + 1 &&
          manualJournalLayout.formScrollHeight <= manualJournalLayout.formClientHeight + 1,
        `Manual journal form must fit without vertical scrolling at 1366x768: ${JSON.stringify(manualJournalLayout)}`
      );
      await page.setViewportSize({ width: 390, height: 844 });
      const mobileManualJournalLayout = await manualJournalPage.evaluate(element => {
        const form = element.querySelector('form');
        return {
          dialogScrollHeight: element.scrollHeight,
          dialogClientHeight: element.clientHeight,
          formScrollHeight: form?.scrollHeight || 0,
          formClientHeight: form?.clientHeight || 0,
          dialogScrollWidth: element.scrollWidth,
          dialogClientWidth: element.clientWidth
        };
      });
      assert.ok(
        mobileManualJournalLayout.dialogScrollHeight <= mobileManualJournalLayout.dialogClientHeight + 1 &&
          mobileManualJournalLayout.formScrollHeight <= mobileManualJournalLayout.formClientHeight + 1 &&
          mobileManualJournalLayout.dialogScrollWidth <= mobileManualJournalLayout.dialogClientWidth + 1,
        `Manual journal form must fit without scrolling at 390x844: ${JSON.stringify(mobileManualJournalLayout)}`
      );
      await manualJournalPage.locator('button[aria-label="بازگشت به مالی و حسابداری"]').click();
      await page.waitForSelector('#ledger-hub');
      assert.equal(await manualJournalPage.count(), 0, 'Manual journal page back action must return to the accounting hub');
      await page.setViewportSize({ width: 1440, height: 900 });

      await ledgerFlyoutBtn.click();
      await page.locator('[data-sidebar-flyout="ledger"]')
        .getByRole('menuitem', { name: 'صدور سند حسابداری دستی' })
        .click();
      await manualJournalPage.waitFor();
      const transactionsNavItem = page.locator('#accounting-sidebar-nav [data-accounting-nav]').filter({ hasText: 'تراکنش‌ها' });
      await transactionsNavItem.click();
      await page.waitForSelector('#transactions-module');
      await page.evaluate(() => {
        (window as any).__e2ePrintInvocations = 0;
        window.print = () => { (window as any).__e2ePrintInvocations += 1; };
      });
      await page.getByRole('button', { name: 'چاپ گزارش تراکنش‌ها' }).click();
      await page.waitForSelector('#transactions-report-print');
      await page.getByRole('button', { name: 'چاپ A4' }).click();
      await page.waitForSelector('#habino-print-portal');
      const transactionPrintResult = await page.evaluate(() => ({
        printCalls: (window as any).__e2ePrintInvocations,
        report: document.querySelector('#habino-print-portal #transactions-report-print')?.textContent || ''
      }));
      assert.equal(transactionPrintResult.printCalls, 1, 'Transaction report must invoke the shared print workflow');
      assert.match(transactionPrintResult.report, /گزارش تراکنش‌ها/);
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await page.locator('[data-modal-portal="true"] button[aria-label="بستن"]').last().click();

      await page.evaluate(() => {
        document.body.style.minHeight = '250vh';
        window.scrollTo({ top: 1000, left: 0, behavior: 'auto' });
      });
      assert.ok(await page.evaluate(() => window.scrollY > 0), 'Regression setup must place the document below the top');
      await page.click('#accounting-sidebar-nav [data-accounting-nav]:has-text("بانک‌ها و صندوق")');
      await page.waitForSelector('#banks-module');
      await page.waitForSelector('#banks-module .bank-card-action');
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'Changing workspace sections must reset the document scroll position');
      await page.evaluate(() => {
        document.body.style.minHeight = '';
      });

      // Cardex modal surface must be fully opaque in both color schemes.
      const assertOpaqueBankCardex = async (theme: 'light' | 'dark') => {
        await page.evaluate(mode => {
          localStorage.setItem('habino_desktop_theme', mode);
          window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: mode }));
        }, theme);
        await page.waitForFunction(mode => document.documentElement.dataset.theme === mode, theme);
        await page.click('#banks-module .bank-card-action');
        const dialog = page.locator('[role="dialog"][aria-labelledby="banks-cardex-title"]');
        await dialog.waitFor();
        const backgroundColor = await dialog.evaluate(element => getComputedStyle(element).backgroundColor);
        const channels = backgroundColor.match(/[\d.]+/g) || [];
        const alpha = channels.length >= 4 ? Number(channels[channels.length - 1]) : 1;
        assert.equal(alpha, 1, `Bank/cash cardex must be opaque in ${theme} theme (got ${backgroundColor})`);
        await page.click('button[aria-label="بستن کارتکس"]');
      };
      await assertOpaqueBankCardex('light');
      await assertOpaqueBankCardex('dark');
      const bankCardTexts = await page.locator('#banks-module .habino-bank-card').allTextContents();
      const savedBankNames = await page.evaluate(() => (
        JSON.parse(window.localStorage.getItem('habino_banks') || '[]')
          .map((bank: { bankName?: string; id?: string }) => ({ id: bank.id, bankName: bank.bankName }))
      ));
      assert.ok(
        bankCardTexts.some(text => text.includes('بانک کارتکس اقساط E2E')),
        `Installment test bank must be visible in the tenant workspace: ${JSON.stringify({ bankCardTexts, savedBankNames })}`
      );
      const installmentBankCard = page.locator('.habino-bank-card')
        .filter({ hasText: 'بانک کارتکس اقساط E2E' });
      await installmentBankCard.locator('.bank-card-action').click();
      const installmentCardexDialog = page.locator('[role="dialog"][aria-labelledby="banks-cardex-title"]');
      await installmentCardexDialog.waitFor();
      const installmentCardexText = await installmentCardexDialog.innerText();
      assert.match(installmentCardexText, /وصول قسط/);
      assert.match(installmentCardexText, /INST-PAY-browser-e2e-cardex-payment/);
      assert.doesNotMatch(installmentCardexText, /اختلاف مانده پایه ثبت‌نشده در ردیف‌ها/);
      assert.equal(
        await installmentCardexDialog.locator('tbody tr')
          .filter({ hasText: 'INST-PAY-browser-e2e-cardex-payment' }).count(),
        1,
        'The installment receipt must render exactly once after atomic invoice/plan/payment setup'
      );
      await page.click('button[aria-label="بستن کارتکس"]');
      await page.evaluate(() => {
        localStorage.setItem('habino_desktop_theme', 'light');
        window.dispatchEvent(new CustomEvent('habino-theme-change', { detail: 'light' }));
      });

      // Checks modal portal positioning & Enter navigation
      await page.click('#accounting-sidebar-nav [data-accounting-nav]:has-text("چک‌های صیادی")');
      await page.waitForSelector('button:has-text("ثبت چک")');
      const openCheckFormButton = page.locator('button:has-text("ثبت چک")').first();
      await openCheckFormButton.click();
      const checkForm = page.locator('form[data-enter-nav="true"]').last();
      await checkForm.waitFor();
      const checkRect = await checkForm.boundingBox();
      assert.ok(checkRect && checkRect.y > 40, 'Check modal must sit clear of top header bar inside portal');
      const modalState = await page.evaluate(() => {
        const portal = document.querySelector<HTMLElement>('[data-modal-portal="true"]');
        const dialog = portal?.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
        return {
          portalVisible: Boolean(portal && getComputedStyle(portal).display !== 'none'),
          background: portal ? getComputedStyle(portal).backgroundColor : '',
          zIndex: portal ? getComputedStyle(portal).zIndex : '',
          focusInsideDialog: Boolean(dialog && document.activeElement && dialog.contains(document.activeElement))
        };
      });
      assert.equal(modalState.portalVisible, true, 'Modal overlay must be rendered and visible');
      assert.notEqual(modalState.background, 'rgba(0, 0, 0, 0)', 'Modal overlay must visibly dim the page');
      assert.equal(modalState.zIndex, '90', 'Modal portal must stay above workspace chrome');
      assert.equal(modalState.focusInsideDialog, true, 'Opening a modal must move focus inside its dialog');

      const focusBoundary = await page.evaluate(() => {
        const dialog = document.querySelector<HTMLElement>('[data-modal-portal="true"] [role="dialog"][aria-modal="true"]');
        if (!dialog) return null;
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        )).filter(element => element.getClientRects().length > 0);
        if (focusable.length < 2) return null;
        focusable[0].focus();
        return { count: focusable.length };
      });
      assert.ok(focusBoundary, 'The check dialog must expose focusable controls for keyboard navigation');
      await page.keyboard.press('Shift+Tab');
      assert.equal(
        await page.evaluate(() => {
          const dialog = document.querySelector('[data-modal-portal="true"] [role="dialog"][aria-modal="true"]');
          const focusable = dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
          )).filter(element => element.getClientRects().length > 0) : [];
          return focusable.length > 0 && document.activeElement === focusable[focusable.length - 1];
        }),
        true,
        'Shift+Tab from the first modal control must wrap to the last'
      );
      await page.keyboard.press('Tab');
      assert.equal(
        await page.evaluate(() => {
          const dialog = document.querySelector('[data-modal-portal="true"] [role="dialog"][aria-modal="true"]');
          const focusable = dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )).filter(element => element.getClientRects().length > 0) : [];
          return focusable.length > 0 && document.activeElement === focusable[0];
        }),
        true,
        'Tab from the last modal control must wrap to the first'
      );
      await page.keyboard.press('Escape');
      assert.equal(await openCheckFormButton.evaluate(element => element === document.activeElement), true, 'Closing a modal must restore focus to its opener');

      await context.close();
      console.log('✓ 4. Desktop E2E: single scroll, contrast, modal portals/focus, compact forms, print isolation, and navigation flyouts passed');
    }

    // 5. Mobile (390x844): Installment Persian Digits + (N/2)+1 Formula, Transaction Simplification
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true
      });
      const page = await context.newPage();
      page.on('pageerror', err => pageErrors.push(`mobile: ${err.message}`));
      await page.addInitScript(`
        (() => {
          const nativeMatchMedia = window.matchMedia.bind(window);
          window.matchMedia = query => {
            const result = nativeMatchMedia(query);
            if (query !== '(hover: hover) and (pointer: fine)') return result;
            return {
              matches: false,
              media: result.media,
              onchange: result.onchange,
              addListener: result.addListener.bind(result),
              removeListener: result.removeListener.bind(result),
              addEventListener: result.addEventListener.bind(result),
              removeEventListener: result.removeEventListener.bind(result),
              dispatchEvent: result.dispatchEvent.bind(result)
            };
          };
        })();
      `);
      await seedTenantWorkspaceStorage(page);
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.waitForSelector('#dashboard-title', { timeout: 15_000 });

      // Mobile Axe, RTL, and horizontal overflow check
      const mobileLayout = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const culprits = Array.from(document.querySelectorAll<HTMLElement>('main *, header *'))
          .filter(el => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && (rect.right > vw + 1 || rect.left < -1) && getComputedStyle(el).position !== 'fixed';
          })
          .slice(0, 8)
          .map(el => `${el.tagName.toLowerCase()}#${el.id || ''}.${String(el.className || '').slice(0, 60)} (left=${Math.round(el.getBoundingClientRect().left)}, right=${Math.round(el.getBoundingClientRect().right)}, w=${Math.round(el.getBoundingClientRect().width)})`);
        return {
          dir: document.documentElement.getAttribute('dir') || getComputedStyle(document.documentElement).direction,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: vw,
          culprits
        };
      });
      assert.equal(mobileLayout.dir, 'rtl', 'Mobile dashboard must remain RTL');
      assert.ok(
        mobileLayout.scrollWidth <= mobileLayout.clientWidth + 1,
        `Mobile dashboard overflowed horizontally (${mobileLayout.scrollWidth} > ${mobileLayout.clientWidth}): ${mobileLayout.culprits.join(' | ')}`
      );
      const mobileAxe = await new AxeBuilder({ page }).analyze();
      const mobileSerious = mobileAxe.violations.filter(v => v.impact === 'critical' || v.impact === 'serious');
      if (mobileSerious.length > 0) {
        for (const v of mobileSerious) {
          console.warn(`[Axe mobile] ${v.id} (${v.impact}, ${v.nodes.length}):`);
          for (const n of v.nodes.slice(0, 6)) {
            console.warn(`  - ${n.target.join(' ')} | ${n.html.slice(0, 120)}`);
          }
        }
      }
      assert.equal(
        mobileSerious.length,
        0,
        `Axe critical/serious violations on mobile dashboard: ${mobileSerious.map(v => `${v.id}:${v.nodes.length}`).join(', ')}`
      );

      // Touch viewport uses the mobile drawer and no-hover flyout behavior.
      await page.locator('button[aria-label="باز کردن منوی ناوبری"]').tap();
      await page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="reports"]').tap();
      await page.waitForSelector('[data-sidebar-mobile-flyout="reports"]');
      assert.equal(await page.locator('[data-sidebar-flyout-back]').count(), 0, 'Mobile flyouts must not expose a back button');
      await page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="reports"]').tap();
      assert.equal(await page.locator('[data-sidebar-mobile-flyout]').count(), 0, 'Tapping the active mobile parent must close its flyout');

      await page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="reports"]').tap();
      await page.waitForSelector('[data-sidebar-mobile-flyout="reports"]');
      await page.locator('#accounting-sidebar-nav [data-accounting-nav]').filter({ hasText: 'داشبورد' }).first().tap();
      assert.equal(await page.locator('[data-sidebar-mobile-flyout]').count(), 0, 'Tapping outside the mobile flyout must close it');
      await page.locator('button[aria-label="باز کردن منوی ناوبری"]').tap();
      await page.locator('#accounting-sidebar-nav [data-sidebar-flyout-trigger="settings"]').tap();
      await page.waitForSelector('[data-sidebar-mobile-flyout="settings"]');
      await page.locator('[data-sidebar-mobile-flyout="settings"] [data-settings-subtab="business"]').tap();
      assert.equal(await page.locator('[data-sidebar-mobile-flyout]').count(), 0, 'Selecting a mobile settings item must collapse the drawer submenu');

      // Navigate via mobile drawer to Installments
      await page.locator('button[aria-label="باز کردن منوی ناوبری"]').tap();
      await page.locator('[data-accounting-nav]:has-text("اقساط")').tap();
      await page.waitForSelector('button:has-text("ایجاد برنامه تقسیط")');
      await page.click('button:has-text("ایجاد برنامه تقسیط")');
      await page.waitForSelector('form[data-enter-nav="true"] select');

      await page.selectOption('form[data-enter-nav="true"] select', 'e2e-inv-101');
      const inputs = page.locator('form[data-enter-nav="true"] input[type="text"]');
      assert.equal(await inputs.nth(0).getAttribute('inputmode'), 'numeric');
      assert.equal(await inputs.nth(2).getAttribute('inputmode'), 'decimal');
      const installmentForm = page.locator('form[data-enter-nav="true"]').last();
      const installmentSize = await installmentForm.evaluate(element => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      }));
      assert.ok(
        installmentSize.scrollWidth <= installmentSize.clientWidth + 1,
        `Installment form must fit mobile viewport without horizontal scrolling (${installmentSize.scrollWidth} > ${installmentSize.clientWidth})`
      );
      await inputs.nth(0).fill('۵'); // installmentCount = 5 (Persian digit)
      await inputs.nth(2).fill('۲'); // monthlyCommissionRate = 2 (Persian digit)
      await inputs.nth(3).fill('۱۰۰۰۰۰'); // operationCost = 100,000
      await page.locator('form[data-enter-nav="true"] input[type="checkbox"]').check(); // headInterest => (5/2 + 1) = 3.5 * 2% = 7% -> 700,000

      const estimateText = await page.locator('form[data-enter-nav="true"]').innerText();
      assert.match(estimateText, /۱۰٬۸۰۰٬۰۰۰|10,800,000/); // 10,000,000 + 700,000 + 100,000
      await page.keyboard.press('Escape');

      // Navigate to Transactions and verify simplified purpose/counter account labels
      await page.click('button[aria-label="باز کردن منوی ناوبری"]');
      await page.click('[data-accounting-nav]:has-text("تراکنش‌ها")');
      await page.waitForSelector('button:has-text("ثبت تراکنش جدید")');
      await page.click('button:has-text("ثبت تراکنش جدید")');
      const transactionForm = page.locator('form[data-enter-nav="true"]').last();
      const txFormText = await transactionForm.innerText();
      assert.match(txFormText, /دسته‌بندی حساب \/ ماهیت رویداد/);
      assert.match(txFormText, /نوع هزینه \/ سرفصل درآمد/);
      const transactionSize = await transactionForm.evaluate(element => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      }));
      assert.ok(
        transactionSize.scrollWidth <= transactionSize.clientWidth + 1,
        `Transaction form must fit mobile viewport without horizontal scrolling (${transactionSize.scrollWidth} > ${transactionSize.clientWidth})`
      );
      await transactionForm.locator('input[type="text"]').first().fill('آزمون تایپ موبایل');
      assert.equal(await transactionForm.locator('input[type="text"]').first().inputValue(), 'آزمون تایپ موبایل');
      await transactionForm.locator('input[type="number"]').first().fill('125000');
      assert.equal(await transactionForm.locator('input[type="number"]').first().inputValue(), '125000');

      await context.close();
      console.log('✓ 3. Mobile E2E: Persian digits in installment form, (N/2)+1 head interest math, and transaction form simplification passed');
    }

    // 4. Admin Console (/admin): Theme Toggle, Sidebar Accordions, Admin-Only Guild Strategy, Responsive Tables, Support Directory
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      page.on('pageerror', err => pageErrors.push(`admin: ${err.message}`));
      await page.addInitScript(() => {
        if (window.sessionStorage.getItem('habino_admin_e2e_seeded')) return;
        window.sessionStorage.setItem('habino_admin_e2e_seeded', '1');
        localStorage.setItem('habino_desktop_theme', 'light');
        localStorage.setItem('habino_current_user', JSON.stringify({
          id: 'superadmin-e2e',
          fullName: 'فرید تهرانی',
          email: 'tehrani.smart51@gmail.com',
          role: 'super_admin',
          adminTier: 'founder',
          tenantId: 'tenant-main',
          permissions: ['*']
        }));
      });
      await page.goto(`${baseUrl}/?view=admin`, { waitUntil: 'networkidle' });
      await page.waitForSelector('.habino-admin-theme', { timeout: 15_000 });
      assert.equal(await page.locator('#accounting-sidebar-nav').count(), 0, 'Platform control plane must not expose the tenant accounting workspace');
      const lightBg = await page.locator('.habino-admin-theme').evaluate(el => getComputedStyle(el).backgroundColor);
      await page.click('.habino-admin-theme button[aria-label*="حالت شب"], .habino-admin-theme button[title*="حالت شب"]');
      const isDarkAfterToggle = await page.evaluate(() => document.documentElement.classList.contains('dark'));
      const darkBg = await page.locator('.habino-admin-theme').evaluate(el => getComputedStyle(el).backgroundColor);
      assert.equal(isDarkAfterToggle, true, 'Admin theme toggle must enable html.dark');
      assert.notEqual(lightBg, darkBg, 'Admin light and dark backgrounds must be visually distinct');

      // Switch back to light for visibility checks and admin-only navigation
      await page.click('.habino-admin-theme button[aria-label*="حالت روز"], .habino-admin-theme button[title*="حالت روز"]');
      assert.ok((await page.locator('#admin-sidebar-navigation [data-admin-accordion]').count()) >= 2, 'Admin sidebar must use collapsible accordions');
      const auditAccordion = page.locator('#admin-sidebar-navigation [data-admin-accordion="audit"]');
      if ((await auditAccordion.getAttribute('aria-expanded')) === 'false') {
        await auditAccordion.click();
      }
      const sidebarText = await page.locator('#admin-sidebar-navigation').innerText();
      assert.match(sidebarText, /استراتژی اصناف کسب‌وکار/, 'Guild strategy must remain available inside the Admin control plane');
      await page.click('#admin-sidebar-navigation [data-admin-nav]:has-text("استراتژی اصناف کسب‌وکار")');
      await page.waitForSelector('main h2:has-text("استراتژی اصناف کسب‌وکار")');

      // Expand Platform Governance accordion if needed and test Operators table zero horizontal overflow
      const platformGovernanceBtn = page.locator('#admin-sidebar-navigation [data-admin-accordion="operators"]');
      if ((await platformGovernanceBtn.getAttribute('aria-expanded')) === 'false') {
        await platformGovernanceBtn.click();
      }
      await page.click('#admin-sidebar-navigation [data-admin-nav]:has-text("مدیریت اپراتورها")');
      await page.waitForSelector('#admin-operators-table');
      const opsOverflow = await page.locator('#admin-operators-table').evaluate(el => {
        const wrapper = el.parentElement;
        return wrapper ? wrapper.scrollWidth <= wrapper.clientWidth + 1 : true;
      });
      assert.equal(opsOverflow, true, 'Platform Operators table must fit cleanly without horizontal scrollbar on desktop');

      // Test Support Desk full-screen workspace + Integrated Tenant Directory
      const supportOpsBtn = page.locator('#admin-sidebar-navigation [data-admin-accordion="support"]');
      if ((await supportOpsBtn.getAttribute('aria-expanded')) === 'false') {
        await supportOpsBtn.click();
      }
      await page.click('#admin-sidebar-navigation [data-admin-nav]:has-text("میز کار پشتیبانی و دایرکتوری")');
      await page.waitForSelector('#support-workspace-fullscreen');
      await page.click('#support-workspace-fullscreen [data-support-tab="directory"]');
      await page.waitForSelector('#support-integrated-tenant-directory');
      const dirOverflow = await page.locator('#support-integrated-tenant-directory').evaluate(el => el.scrollWidth <= el.clientWidth + 1);
      assert.equal(dirOverflow, true, 'Integrated Tenant Directory inside Support workspace must have zero horizontal overflow');

      // Test modernized Admin License Manager (no tenant upsell store CTAs)
      const commercialBtn = page.locator('#admin-sidebar-navigation [data-admin-accordion="billing"]');
      if ((await commercialBtn.getAttribute('aria-expanded')) === 'false') {
        await commercialBtn.click();
      }
      await page.click('#admin-sidebar-navigation [data-admin-nav]:has-text("صدور و تمدید لایسنس و افزونه")');
      await page.waitForSelector('#license-manager-module');
      const licenseText = await page.locator('#license-manager-module').innerText();
      assert.doesNotMatch(licenseText, /فروشگاه افزونه‌ها|خرید و ارتقای اشتراک|خرید و تمدید اشتراک/, 'Admin License view must not display tenant-facing upsell store buttons');

      // Test V1.0-only Roadmap Studio + Future Accounting Roadmap tab
      await page.click('#admin-sidebar-navigation [data-admin-nav]:has-text("نقشهٔ راه V1.0 و ایجنت‌ها")');
      await page.waitForSelector('#roadmap-studio', { timeout: 10_000 });
      const roadmapText = await page.locator('#roadmap-studio').innerText();
      assert.doesNotMatch(
        roadmapText,
        /SQLite|Electron|Tauri|Hybrid LAN|W3C DID|تسویه همتابه‌همتا|چندکشوری خاورمیانه/,
        'Roadmap Studio must hide Desktop OS, Landing, MENA, P2P, and future-version noise by default'
      );
      await page.click('#roadmap-studio button:has-text("نقشه راه آینده هابینو حسابداری")');
      await page.waitForSelector('#future-accounting-roadmap-view', { timeout: 5_000 });
      const futureRoadmapText = await page.locator('#future-accounting-roadmap-view').innerText();
      assert.match(futureRoadmapText, /OCR|چندانباره|متریال تولید/, 'Future Accounting Roadmap must show future Habino Accounting modules');
      assert.doesNotMatch(futureRoadmapText, /مناقصه کور|W3C DID|تسویه همتابه‌همتا/, 'Future Accounting Roadmap must remain strictly focused on Habino Accounting');

      await context.close();
      console.log('✓ 4. Admin console E2E: themes, role-gated guild strategy, responsive tables, Support directory, License, and V1.0 Roadmap passed');
    }

    // 5. Tenant support role: read-only control plane without tenant write or infrastructure tools
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      page.on('pageerror', err => pageErrors.push(`support: ${err.message}`));
      await page.addInitScript(() => {
        localStorage.setItem('habino_desktop_theme', 'light');
        localStorage.setItem('habino_current_user', JSON.stringify({
          id: 'support-e2e',
          fullName: 'پشتیبان آزمایشی',
          email: 'support-e2e@habino.local',
          role: 'hubino_support',
          adminTier: 'support',
          tenantId: 'tenant-main',
          permissions: []
        }));
      });
      await page.goto(`${baseUrl}/?view=admin`, { waitUntil: 'networkidle' });
      await page.waitForSelector('text=برای ورود به کنسول ابتدا وارد شوید');
      assert.equal(await page.locator('#admin-sidebar-navigation').count(), 0, 'A localStorage-seeded support identity must not grant control-plane access');
      assert.equal(await page.locator('#accounting-sidebar-nav').count(), 0, 'Unverified support identity must not enter the tenant accounting workspace');
      await context.close();
      console.log('✓ 5. Production auth E2E: unverified support data in localStorage does not grant platform or tenant access');
    }

    // 6. Offline/Online resilience & rapid double-click idempotency
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      page.on('pageerror', err => pageErrors.push(`offline: ${err.message}`));
      await seedTenantWorkspaceStorage(page, 'tenant_owner');
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.waitForSelector('#dashboard-title', { timeout: 15_000 });

      // Warm lazy-loaded module chunks online (before Service Worker takes over on reload)
      await page.click('#accounting-sidebar-nav [data-accounting-nav]:has-text("صدور فاکتور")');
      await page.waitForSelector('#invoices-module', { timeout: 10_000 });
      await page.click('#accounting-sidebar-nav [data-accounting-nav]:has-text("چک‌های صیادی")');
      await page.waitForSelector('button:has-text("ثبت چک")', { timeout: 10_000 });

      const invoiceCountBefore = await page.evaluate(() => {
        const raw = localStorage.getItem('habino_invoices') || localStorage.getItem('habino_invoices_tenant-main');
        return raw ? (JSON.parse(raw) as unknown[]).length : -1;
      });

      // Go offline: UI navigation must continue working without crashes
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.waitForTimeout(200);
      await page.click('#accounting-sidebar-nav [data-accounting-nav]:has-text("صدور فاکتور")');
      await page.waitForSelector('#invoices-module', { timeout: 10_000 });

      // Double-click quick navigation safety: rapid clicks create no duplicates or crashes
      const checkNav = page.locator('#accounting-sidebar-nav [data-accounting-nav]:has-text("چک‌های صیادی")');
      await checkNav.dblclick();
      await page.waitForSelector('button:has-text("ثبت چک")', { timeout: 10_000 });

      // Return online: verify workspace stays healthy and no duplicate invoices appeared
      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.waitForTimeout(250);
      const invoiceCountAfter = await page.evaluate(() => {
        const raw = localStorage.getItem('habino_invoices') || localStorage.getItem('habino_invoices_tenant-main');
        return raw ? (JSON.parse(raw) as unknown[]).length : -1;
      });
      assert.equal(invoiceCountAfter, invoiceCountBefore, 'Offline/online toggle and rapid clicks must not duplicate invoices');
      await context.close();
      console.log('✓ 6. Offline/online resilience & rapid double-click idempotency passed');
    }

    assert.equal(pageErrors.length, 0, `Uncaught browser runtime errors: ${pageErrors.join(' | ')}`);
    console.log('ALL REAL BROWSER E2E TESTS PASSED.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
  }
}

run().catch(async err => {
  const reproDir = path.join(ROOT, 'artifacts', 'qa-repro');
  fs.mkdirSync(reproDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.writeFileSync(
    path.join(reproDir, `browser-e2e-${stamp}.json`),
    JSON.stringify({
      testId: 'browser-e2e',
      timestamp: stamp,
      error: err instanceof Error ? err.message : String(err),
      tenantId: process.env.TEST_TENANT_ID || null,
      payload: null
    }, null, 2)
  );
  console.error('Browser E2E suite failed:', err);
  process.exit(1);
});
