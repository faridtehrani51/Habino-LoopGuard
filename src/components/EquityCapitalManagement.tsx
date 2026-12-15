import React, { useEffect, useMemo, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useAccounting } from '../lib/store';
import { generateNextTafsiliCode, getUnifiedFloatingTafsiliList, saveFloatingTafsili } from '../lib/floatingTafsiliEngine';
import { getCurrentJalaliDate } from '../lib/dateUtils';
import { formatCurrency } from '../lib/currencyUtils';
import {
  buildEquityEventJournal,
  buildDividendJournal,
  buildOpeningShareCapitalJournal,
  buildOpeningEquityClassificationJournal,
  buildShareIssueJournal,
  allocateWholeShareRights,
  calculateNetProfitForPeriod,
  calculateRightsEntitlements,
  calculateStatutoryReserveAllocation,
  buildFixedAssetOpeningJournal,
  transferPartnershipInterest,
  transferShares,
  validateEquityOpeningProfile
} from '../lib/equityCapitalEngine';
import { getLatestEquityProfile, getLatestOwnershipPositions, loadEquityRecords, saveEquityRecord } from '../lib/equityRepository';
import { AccountingEntry, EquityCompanyProfile, EquityEvent, EquityOwnershipPosition, FixedAssetClass, FixedAssetRecord } from '../types';
import { BankLogo } from './common/BankLogo';
import { FieldHelpTooltip } from './common/FieldHelpTooltip';

const JOURNAL_ACCOUNTS = [
  { code: '10101', title: 'صندوق و موجودی نقد' },
  { code: '10102', title: 'بانک‌ها و حساب‌های جاری' },
  { code: '20101', title: 'حساب‌های پرداختنی تجاری' },
  { code: '30102', title: 'جاری شرکا و سهامداران' },
  { code: '30104', title: 'سرمایه تعهدشده پرداخت‌نشده' },
  { code: '30105', title: 'صرف سهام' },
  { code: '30201', title: 'سود (زیان) انباشته' },
  { code: '30301', title: 'مازاد تجدید ارزیابی' },
  { code: '30401', title: 'اندوخته قانونی' },
  { code: '30402', title: 'اندوخته اختیاری' },
  { code: '20402', title: 'سود سهام پرداختنی' }
];

const EVENT_LABELS = {
  capital_increase: 'افزایش سرمایه',
  capital_decrease: 'کاهش سرمایه',
  partner_admission: 'ورود شریک با صدور سهم/سهم‌الشرکه',
  partner_exit: 'خروج شریک با انتقال مالکیت',
  profit_appropriation: 'تخصیص سود به اندوخته‌ها',
  dividend_declaration: 'تصویب سود سهام',
  dividend_payment: 'پرداخت سود سهام'
} as const;
type EquityOperationType = keyof typeof EVENT_LABELS | 'share_transfer';
const isCapitalIncreaseEventType = (eventType: EquityOperationType): boolean =>
  eventType === 'capital_increase' || eventType === 'partner_admission';
const isCapitalDecreaseEventType = (eventType: EquityOperationType): boolean => eventType === 'capital_decrease';

const FIXED_ASSET_ACCOUNTS: Record<FixedAssetClass, string> = {
  land: '20601', building: '20602', machinery: '20603', equipment: '20603',
  furniture: '20604', vehicle: '20605', other: '20603'
};

export const EquityCapitalManagement: React.FC = () => {
  const {
    accountingEntries,
    postAccountingEntriesWithTreasurySync,
    bankAccounts,
    clients,
    activeTenant,
    currentUser,
    settings
  } = useAccounting();
  const tenantId = activeTenant?.id && activeTenant.id !== 'all'
    ? activeTenant.id
    : currentUser?.tenantId || 'tenant-main';
  const tenantBankAccounts = useMemo(
    () => bankAccounts.filter(account => (account.tenantId || 'tenant-main') === tenantId),
    [bankAccounts, tenantId]
  );
  const [partnerRefresh, setPartnerRefresh] = useState(0);
  const partners = useMemo(() => getUnifiedFloatingTafsiliList(clients)
    .filter(account => account.type === 'partner' && account.isActive !== false)
    .filter(account => account.tenantId === tenantId), [clients, tenantId, partnerRefresh]);
  const [profile, setProfile] = useState<EquityCompanyProfile | null>(null);
  const [positions, setPositions] = useState<EquityOwnershipPosition[]>([]);
  const [events, setEvents] = useState<EquityEvent[]>([]);
  const [fixedAssets, setFixedAssets] = useState<FixedAssetRecord[]>([]);
  const [ownershipEffectiveDate, setOwnershipEffectiveDate] = useState(getCurrentJalaliDate());
  const [activeTab, setActiveTab] = useState<'profile' | 'ownership' | 'events' | 'assets'>('profile');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [eventType, setEventType] = useState<EquityOperationType>('capital_increase');
  const [eventDate, setEventDate] = useState(getCurrentJalaliDate());
  const [profitPeriodStart, setProfitPeriodStart] = useState(`${getCurrentJalaliDate().slice(0, 4)}/01/01`);
  const [profitPeriodEnd, setProfitPeriodEnd] = useState(getCurrentJalaliDate());
  const [eventAmount, setEventAmount] = useState(0);
  const [sourceAccount, setSourceAccount] = useState('10102');
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');
  const [approvalReference, setApprovalReference] = useState('');
  const [ownerCode, setOwnerCode] = useState('');
  const [transferToCode, setTransferToCode] = useState('');
  const [shareCount, setShareCount] = useState(0);
  const [interestPercent, setInterestPercent] = useState(0);
  const [issuedSharesByOwner, setIssuedSharesByOwner] = useState<Record<string, number>>({});
  const [unpaidCapital, setUnpaidCapital] = useState(0);
  const [sharePremium, setSharePremium] = useState(0);
  const [optionalReserve, setOptionalReserve] = useState(0);
  const [openingApprovalReference, setOpeningApprovalReference] = useState('');
  const [classificationAccountCode, setClassificationAccountCode] = useState<'30201' | '30301' | '30401' | '30402'>('30201');
  const [newPartnerTitle, setNewPartnerTitle] = useState('');
  const [assetTag, setAssetTag] = useState('');
  const [assetTitle, setAssetTitle] = useState('');
  const [assetClass, setAssetClass] = useState<FixedAssetClass>('equipment');
  const [assetAcquisitionDate, setAssetAcquisitionDate] = useState(getCurrentJalaliDate());
  const [assetInServiceDate, setAssetInServiceDate] = useState(getCurrentJalaliDate());
  const [assetGrossCost, setAssetGrossCost] = useState(0);
  const [assetAccumulatedDepreciation, setAssetAccumulatedDepreciation] = useState(0);
  const [assetResidualValue, setAssetResidualValue] = useState(0);
  const [assetUsefulLifeMonths, setAssetUsefulLifeMonths] = useState(0);
  const [assetDepreciationMethod, setAssetDepreciationMethod] = useState<FixedAssetRecord['depreciationMethod']>('straight_line');
  const [assetValuationReference, setAssetValuationReference] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      getLatestEquityProfile(tenantId),
      loadEquityRecords<EquityOwnershipPosition>('equityOwnershipPositions', tenantId),
      loadEquityRecords<EquityEvent>('equityEvents', tenantId),
      loadEquityRecords<FixedAssetRecord>('fixedAssets', tenantId)
    ]).then(([savedProfile, savedPositions, savedEvents, savedAssets]) => {
      if (!active) return;
      setProfile(savedProfile || {
        id: uuidv4(), tenantId, legalForm: 'other', registeredCapital: 0,
        currency: settings.currency, effectiveDate: getCurrentJalaliDate(), version: 1
      });
      setPositions(getLatestOwnershipPositions(
        savedPositions,
        getCurrentJalaliDate()
      ));
      setOwnershipEffectiveDate(savedPositions
        .map(position => position.effectiveDate)
        .sort((left, right) => right.localeCompare(left))[0] || savedProfile?.effectiveDate || getCurrentJalaliDate());
      setEvents(savedEvents.sort((left, right) => right.effectiveDate.localeCompare(left.effectiveDate)));
      setFixedAssets(savedAssets.filter(asset => asset.status === 'active'));
    }).catch(loadError => {
      if (active) setError(loadError instanceof Error ? loadError.message : String(loadError));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [tenantId, settings.currency]);

  const equityAccountBalance = (accountCode: string, tafsiliCode?: string) => accountingEntries
    .filter(entry => entry.accountCode === accountCode && (!tafsiliCode || entry.tafsiliCode === tafsiliCode))
    .reduce((balance, entry) => balance + Number(entry.credit || 0) - Number(entry.debit || 0), 0);
  const calculatedPeriodProfit = useMemo(() => {
    try {
      return calculateNetProfitForPeriod(accountingEntries, profitPeriodStart, profitPeriodEnd);
    } catch {
      return 0;
    }
  }, [accountingEntries, profitPeriodStart, profitPeriodEnd]);

  const saveCompanyProfile = async () => {
    if (!profile) return;
    setError(null);
    setMessage(null);
    const errors = validateEquityOpeningProfile(profile, positions);
    if (errors.length > 0) {
      setError(errors.join(' '));
      return;
    }
    await saveEquityRecord('equityCompanyProfiles', { ...profile, updatedAt: new Date().toISOString() });
    setMessage('پروفایل سرمایه به‌صورت محلی ذخیره شد؛ در صورت اتصال، همگام‌سازی در صف قرار گرفت.');
  };

  const postOpeningCapitalJournal = async () => {
    if (!profile || !openingApprovalReference.trim()) {
      setError('پروفایل سرمایه و مرجع اسناد ثبتی/مصوبه افتتاحیه الزامی است.');
      return;
    }
    setError(null);
    setMessage(null);
    const validationErrors = validateEquityOpeningProfile(profile, positions);
    if (validationErrors.length > 0) {
      setError(validationErrors.join(' '));
      return;
    }
    const documentNumber = `DOC-OPN-EQ-${tenantId}-${profile.effectiveDate.replace(/[^0-9]/g, '')}`;
    if (accountingEntries.some(entry => entry.documentNumber === documentNumber)) {
      setError('سند افتتاحیه سرمایه با همین تاریخ قبلاً ثبت شده است.');
      return;
    }
    const paidCapital = positions.reduce((total, position) => total + position.paidCapital, 0);
    const alreadyPosted30101 = Math.max(0, equityAccountBalance('30101'));
    const alreadyPosted30104 = Math.max(0, -equityAccountBalance('30104'));
    const incrementalPaidCapital = Math.max(0, paidCapital - Math.max(0, alreadyPosted30101 - alreadyPosted30104));
    if (equityAccountBalance('30103') + 0.01 < incrementalPaidCapital) {
      setError('مانده بستانکار حساب تراز افتتاحیه برای طبقه‌بندی آورده پرداخت‌شده کافی نیست. ابتدا دارایی‌ها و بدهی‌های اول دوره را تطبیق کنید.');
      return;
    }
    try {
      let journal: Omit<AccountingEntry, 'id'>[];
      if (alreadyPosted30101 > 0.01) {
        const incrementalPositions = positions.map(position => {
          const ownerPosted = Math.max(0, equityAccountBalance('30101', position.ownerTafsiliCode));
          const deltaCommitted = Math.max(0, position.committedCapital - ownerPosted);
          const deltaPaid = Math.max(0, Math.min(deltaCommitted, position.paidCapital - ownerPosted));
          return {
            ...position,
            committedCapital: deltaCommitted,
            paidCapital: deltaPaid
          };
        }).filter(position => position.committedCapital > 0.01);
        const incrementalRegisteredCapital = incrementalPositions.reduce((sum, pos) => sum + pos.committedCapital, 0);
        if (incrementalRegisteredCapital <= 0.01) {
          setError('کل سرمایه ثبت‌شده شرکا قبلاً در حساب ۳۰۱۰۱ ثبت شده است.');
          return;
        }
        const incrementalProfile: EquityCompanyProfile = {
          ...profile,
          registeredCapital: incrementalRegisteredCapital
        };
        journal = buildOpeningShareCapitalJournal({
          tenantId,
          documentNumber,
          effectiveDate: profile.effectiveDate,
          profile: incrementalProfile,
          positions: incrementalPositions
        });
      } else {
        journal = buildOpeningShareCapitalJournal({
          tenantId,
          documentNumber,
          effectiveDate: profile.effectiveDate,
          profile,
          positions
        });
      }
      await postAccountingEntriesWithTreasurySync(journal);
      await createEvent('opening', {
        registeredCapital: profile.registeredCapital,
        paidCapital,
        uncalledCapital: profile.registeredCapital - paidCapital,
        ownership: positions.map(position => ({
          ownerTafsiliCode: position.ownerTafsiliCode,
          ownershipPercent: position.ownershipPercent,
          committedCapital: position.committedCapital,
          paidCapital: position.paidCapital
        }))
      }, documentNumber, profile.effectiveDate, openingApprovalReference);
      setMessage(`سند افتتاحیه سرمایه ${documentNumber} در دفترکل ثبت شد.`);
    } catch (openingError) {
      setError(openingError instanceof Error ? openingError.message : String(openingError));
    }
  };

  const classifyOpeningEquityBalance = async (targetAccountCode?: '30201' | '30301' | '30401' | '30402') => {
    const accountCodeToUse = targetAccountCode || classificationAccountCode;
    if (!profile || !openingApprovalReference.trim()) {
      setError('برای طبقه‌بندی مانده افتتاحیه، مرجع مدرک الزامی است.');
      return;
    }
    const balance = equityAccountBalance('30103');
    if (Math.abs(balance) < 0.01) {
      setError('حساب تراز افتتاحیه مانده‌ای برای طبقه‌بندی ندارد.');
      return;
    }
    const account = JOURNAL_ACCOUNTS.find(item => item.code === accountCodeToUse);
    if (!account) return;
    const baseDocNumber = `DOC-OPN-EQ-CLASS-${tenantId}-${profile.effectiveDate.replace(/[^0-9]/g, '')}-${accountCodeToUse}`;
    let documentNumber = baseDocNumber;
    let suffix = 2;
    while (accountingEntries.some(entry => entry.documentNumber === documentNumber)) {
      documentNumber = `${baseDocNumber}-${suffix}`;
      suffix += 1;
    }
    try {
      const journal = buildOpeningEquityClassificationJournal({
        tenantId,
        documentNumber,
        effectiveDate: profile.effectiveDate,
        amount: balance,
        accountCode: accountCodeToUse,
        accountTitle: account.title,
        approvalReference: openingApprovalReference
      });
      await postAccountingEntriesWithTreasurySync(journal);
      await createEvent('opening', {
        classificationAccountCode: accountCodeToUse,
        classifiedBalance: balance
      }, documentNumber, profile.effectiveDate, openingApprovalReference);
      setMessage(`مانده حساب ۳۰۱۰۳ با سند ${documentNumber} به «${account.title}» منتقل و بسته شد.`);
    } catch (classificationError) {
      setError(classificationError instanceof Error ? classificationError.message : String(classificationError));
    }
  };

  const postFixedAssetOpening = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!assetValuationReference.trim()) {
      setError('مدرک مالکیت/ارزش‌گذاری دارایی الزامی است.');
      return;
    }
    if (fixedAssets.some(asset => asset.assetTag.toLowerCase() === assetTag.trim().toLowerCase())) {
      setError('شناسه دارایی در رجیستر همین مستأجر تکراری است.');
      return;
    }

    const assetId = uuidv4();
    const documentNumber = `DOC-OPN-ASSET-${assetId}`;
    const asset: FixedAssetRecord = {
      id: assetId,
      tenantId,
      assetTag: assetTag.trim(),
      title: assetTitle.trim(),
      assetClass,
      accountCode: FIXED_ASSET_ACCOUNTS[assetClass],
      acquisitionDate: assetAcquisitionDate,
      inServiceDate: assetInServiceDate,
      grossCost: assetGrossCost,
      accumulatedDepreciation: assetAccumulatedDepreciation,
      residualValue: assetResidualValue,
      usefulLifeMonths: assetDepreciationMethod === 'none' ? undefined : assetUsefulLifeMonths,
      depreciationMethod: assetDepreciationMethod,
      valuationReference: assetValuationReference.trim(),
      journalDocumentNumber: documentNumber,
      status: 'active',
      version: 1,
      updatedAt: new Date().toISOString()
    };

    try {
      const journal = buildFixedAssetOpeningJournal({
        tenantId,
        documentNumber,
        date: profile?.effectiveDate || getCurrentJalaliDate(),
        asset,
        offsetAccountCode: '30103',
        offsetAccountTitle: 'حساب تراز افتتاحیه'
      });
      await postAccountingEntriesWithTreasurySync(journal);
      await saveEquityRecord('fixedAssets', asset);
      setFixedAssets(current => [...current, asset]);
      setAssetTag('');
      setAssetTitle('');
      setAssetGrossCost(0);
      setAssetAccumulatedDepreciation(0);
      setAssetResidualValue(0);
      setAssetUsefulLifeMonths(0);
      setAssetValuationReference('');
      setMessage(`دارایی ${asset.assetTag} و سند افتتاحیه ${documentNumber} ثبت شدند.`);
    } catch (assetError) {
      setError(assetError instanceof Error ? assetError.message : String(assetError));
    }
  };

  const saveOwnershipSnapshot = async () => {
    if (!profile) return;
    setError(null);
    setMessage(null);
    const errors = validateEquityOpeningProfile(profile, positions);
    if (errors.length > 0) {
      setError(errors.join(' '));
      return;
    }
    const datedPositions = positions.map(position => ({
      ...position,
      effectiveDate: ownershipEffectiveDate,
      updatedAt: new Date().toISOString()
    }));
    for (const position of datedPositions) {
      await saveEquityRecord('equityOwnershipPositions', position);
    }
    setPositions(datedPositions);
    setMessage('پروفایل سرمایه و snapshot مالکیت به‌صورت محلی ذخیره شد؛ در صورت اتصال، همگام‌سازی در صف قرار گرفت.');
  };

  const addPartnerPosition = () => {
    const partner = partners.find(item => item.code === ownerCode);
    if (!partner || positions.some(position => position.ownerTafsiliCode === partner.code)) return;
    setPositions(current => [...current, {
      id: uuidv4(), tenantId, ownerTafsiliCode: partner.code, ownerName: partner.title,
      effectiveDate: ownershipEffectiveDate,
      shareCount: profile?.legalForm === 'joint_stock' ? 0 : undefined,
      ownershipPercent: 0, committedCapital: 0, paidCapital: 0, version: 1
    }]);
  };

  const createTenantPartner = () => {
    const title = newPartnerTitle.trim();
    if (!title) return;
    const result = saveFloatingTafsili({
      code: generateNextTafsiliCode('partner', tenantId),
      title,
      type: 'partner',
      tenantId,
      isActive: true
    });
    if (!result.success) {
      setError(result.message);
      return;
    }
    setNewPartnerTitle('');
    setPartnerRefresh(value => value + 1);
    setMessage(`تفصیلی شریک «${title}» برای همین مستأجر ساخته شد.`);
  };

  const updatePosition = (id: string, field: keyof EquityOwnershipPosition, value: string) => {
    setPositions(current => current.map(position => {
      if (position.id !== id) return position;
      const numericFields = ['shareCount', 'ownershipPercent', 'committedCapital', 'paidCapital'];
      return {
        ...position,
        [field]: numericFields.includes(field) ? Number(value) : value
      };
    }));
  };

  const createEvent = async (
    type: EquityEvent['eventType'],
    payload: Record<string, unknown>,
    journalDocumentNumber?: string,
    effectiveDate = eventDate,
    approvalRef = approvalReference
  ) => {
    const event: EquityEvent = {
      id: uuidv4(), tenantId, eventType: type, status: 'posted', effectiveDate,
      payload: { ...payload, approvalReference: approvalRef.trim() },
      journalDocumentNumber, approvalReference: approvalRef.trim(),
      approvedBy: currentUser?.id, approvedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(), version: 1
    };
    await saveEquityRecord('equityEvents', event);
    setEvents(current => [event, ...current]);
  };

  const matchingTreasuryAccounts = useMemo(() => {
    if (sourceAccount !== '10101' && sourceAccount !== '10102') return [];
    const wantCash = sourceAccount === '10101';
    return tenantBankAccounts.filter(account => {
      const isCash = account.accountType === 'cash' || (!account.accountType && account.accountCode === '10101');
      return wantCash ? isCash : !isCash;
    });
  }, [sourceAccount, tenantBankAccounts]);

  useEffect(() => {
    if (sourceAccount !== '10101' && sourceAccount !== '10102') {
      if (selectedBankAccountId) setSelectedBankAccountId('');
      return;
    }
    if (!matchingTreasuryAccounts.some(account => account.id === selectedBankAccountId)) {
      setSelectedBankAccountId(matchingTreasuryAccounts[0]?.id || '');
    }
  }, [sourceAccount, matchingTreasuryAccounts, selectedBankAccountId]);

  const postSelectedEvent = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const eventAmountToPost = eventType === 'profit_appropriation' ? calculatedPeriodProfit : eventAmount;
    if (!profile || !approvalReference.trim()) {
      setError('پروفایل حقوقی و شماره مصوبه/مدرک پشتیبان الزامی است.');
      return;
    }
    const eventId = uuidv4();
    const account = JOURNAL_ACCOUNTS.find(item => item.code === sourceAccount);
    const isCapitalIncreaseEvent = isCapitalIncreaseEventType(eventType);
    const isCapitalDecreaseEvent = isCapitalDecreaseEventType(eventType);
    const isOwnershipTransferEvent = eventType === 'share_transfer' || eventType === 'partner_exit';
    const requiresTreasurySelection =
      (isCapitalIncreaseEvent || isCapitalDecreaseEvent || eventType === 'dividend_payment') &&
      (sourceAccount === '10101' || sourceAccount === '10102');
    const isPaidCashOrBank = isCapitalIncreaseEvent
      ? (eventAmount + sharePremium - unpaidCapital) > 0
      : true;
    const selectedTreasuryAccount = requiresTreasurySelection
      ? matchingTreasuryAccounts.find(item => item.id === selectedBankAccountId)
      : undefined;
    try {
      if (requiresTreasurySelection && isPaidCashOrBank && !selectedTreasuryAccount) {
        throw new Error(
          sourceAccount === '10101'
            ? 'برای ثبت واریز/پرداخت نقدی، انتخاب صندوق مشخص الزامی است. در صورت نبود، ابتدا در بخش «بانک‌ها و صندوق» یک صندوق تعریف کنید.'
            : 'برای ثبت واریز/پرداخت بانکی، انتخاب حساب بانکی مشخص الزامی است. در صورت نبود، ابتدا در بخش «بانک‌ها و صندوق» یک حساب بانکی تعریف کنید.'
        );
      }
      if (isCapitalIncreaseEvent || isCapitalDecreaseEvent || eventType === 'profit_appropriation' || eventType === 'dividend_declaration' || eventType === 'dividend_payment') {
        if (isCapitalDecreaseEvent && !positions.some(position => position.ownerTafsiliCode === ownerCode)) {
          throw new Error('شریک مرتبط با مصوبه سرمایه را انتخاب کنید.');
        }
        if ((isCapitalIncreaseEvent || isCapitalDecreaseEvent) && profile.legalForm === 'joint_stock') {
          if (!Number.isInteger(shareCount) || shareCount <= 0 || !profile.nominalShareValue ||
            Math.abs(eventAmount - shareCount * profile.nominalShareValue) > 0.01) {
            throw new Error('مبلغ تغییر سرمایه سهامی باید با تعداد سهام × ارزش اسمی برابر باشد.');
          }
          if (isCapitalIncreaseEvent &&
            (profile.issuedShares || 0) + shareCount > (profile.authorizedShares || 0)) {
            throw new Error('تعداد سهام جدید از سهام مصوب باقیمانده بیشتر است.');
          }
          if (isCapitalIncreaseEvent &&
            positions.reduce((total, position) => total + (issuedSharesByOwner[position.ownerTafsiliCode] || 0), 0) !== shareCount) {
            throw new Error('جمع سهام تخصیص‌یافته به شرکا باید برابر تعداد سهام جدید باشد.');
          }
          if (isCapitalDecreaseEvent &&
            (Number(positions.find(position => position.ownerTafsiliCode === ownerCode)?.shareCount) || 0) < shareCount) {
            throw new Error('تعداد سهام کاهش‌یافته از سهام شریک بیشتر است.');
          }
        }
        if (isCapitalDecreaseEvent && eventAmount > profile.registeredCapital) {
          throw new Error('کاهش سرمایه نمی‌تواند از سرمایه ثبت‌شده بیشتر باشد.');
        }
        if (isCapitalDecreaseEvent &&
          eventAmount > (positions.find(position => position.ownerTafsiliCode === ownerCode)?.committedCapital || 0)) {
          throw new Error('مبلغ کاهش از تعهد سرمایه شریک بیشتر است.');
        }
        if (isCapitalIncreaseEvent && profile.legalForm !== 'joint_stock' &&
          !partners.some(partner => partner.code === ownerCode)) {
          throw new Error('برای افزایش سرمایه، شریک دریافت‌کننده را انتخاب کنید.');
        }
        if (isCapitalDecreaseEvent && sourceAccount === '30104' &&
          eventAmount > Math.max(0, -equityAccountBalance('30104', ownerCode))) {
          throw new Error('ابطال تعهد از مانده سرمایه پرداخت‌نشده همان شریک بیشتر است.');
        }
        if (isCapitalDecreaseEvent && sourceAccount !== '30104' &&
          eventAmount > (positions.find(position => position.ownerTafsiliCode === ownerCode)?.paidCapital || 0)) {
          throw new Error('بازپرداخت سرمایه از مبلغ پرداخت‌شده همان شریک بیشتر است.');
        }
        if ((isCapitalIncreaseEvent || isCapitalDecreaseEvent || eventType === 'dividend_payment') && !account) {
          throw new Error('حساب طرف سند را انتخاب کنید.');
        }
        if (eventType === 'dividend_declaration' && eventAmount > Math.max(0, equityAccountBalance('30201'))) {
          throw new Error('سود سهام مصوب از مانده بستانکار سود انباشته بیشتر است.');
        }
        if (eventType === 'profit_appropriation' && eventAmountToPost > Math.max(0, equityAccountBalance('30201'))) {
          throw new Error('سود تخصیص‌یافته از مانده بستانکار سود انباشته بیشتر است.');
        }
        if (eventType === 'dividend_payment' && !positions.some(position => position.ownerTafsiliCode === ownerCode)) {
          throw new Error('شریک دریافت‌کننده سود سهام را انتخاب کنید.');
        }
        if (eventType === 'dividend_payment' &&
          eventAmount > Math.max(0, equityAccountBalance('20402', ownerCode))) {
          throw new Error('پرداخت از مانده سود سهام پرداختنی همان شریک بیشتر است.');
        }

        let statutoryReserveAmount = 0;
        if (eventType === 'profit_appropriation') {
          const reserve = calculateStatutoryReserveAllocation(
            eventAmountToPost,
            Math.max(0, equityAccountBalance('30401')),
            profile.registeredCapital
          );
          statutoryReserveAmount = reserve.allocation;
          if (statutoryReserveAmount + optionalReserve <= 0 || statutoryReserveAmount + optionalReserve > eventAmountToPost) {
            throw new Error('مبلغ اندوخته‌ها نامعتبر است یا از سود خالص دوره بیشتر می‌شود.');
          }
        }

        const singleJointStockPartner =
          isCapitalIncreaseEvent && profile.legalForm === 'joint_stock' && sourceAccount === '30102'
            ? (() => {
                const allocatedOwners = positions.filter(pos => (issuedSharesByOwner[pos.ownerTafsiliCode] || 0) > 0);
                return allocatedOwners.length === 1 ? allocatedOwners[0] : undefined;
              })()
            : undefined;
        const sourceTafsiliCode = selectedTreasuryAccount
          ? selectedTreasuryAccount.id
          : singleJointStockPartner?.ownerTafsiliCode;
        const sourceTafsiliTitle = selectedTreasuryAccount
          ? selectedTreasuryAccount.bankName
          : singleJointStockPartner?.ownerName;
        const sourceTafsiliType = selectedTreasuryAccount
          ? ('bank_fund' as const)
          : singleJointStockPartner
            ? ('partner' as const)
            : undefined;

        const journal = eventType === 'dividend_declaration'
          ? buildDividendJournal({ tenantId, eventId, effectiveDate: eventDate, eventType, amount: eventAmount, positions })
          : isCapitalIncreaseEvent && profile.legalForm === 'joint_stock'
            ? buildShareIssueJournal({
                tenantId,
                eventId,
                effectiveDate: eventDate,
                nominalShareValue: profile.nominalShareValue || 0,
                sourceAccountCode: account?.code || '',
                sourceAccountTitle: account?.title || '',
                sourceTafsiliCode,
                sourceTafsiliTitle,
                sourceTafsiliType,
                unpaidCapital,
                sharePremium,
                allocations: positions.map(position => ({
                  ownerTafsiliCode: position.ownerTafsiliCode,
                  ownerName: position.ownerName,
                  shareCount: issuedSharesByOwner[position.ownerTafsiliCode] || 0
                }))
              })
            : buildEquityEventJournal({
              tenantId,
              eventId,
              eventType: isCapitalIncreaseEvent
                ? 'capital_increase'
                : eventType as 'capital_decrease' | 'profit_appropriation' | 'dividend_declaration' | 'dividend_payment',
              effectiveDate: eventDate,
              amount: eventType === 'profit_appropriation' ? statutoryReserveAmount + optionalReserve : eventAmount,
              sourceAccountCode: account?.code,
              sourceAccountTitle: account?.title,
              sourceTafsiliCode,
              sourceTafsiliTitle,
              sourceTafsiliType,
              ownerTafsiliCode: ownerCode || undefined,
              ownerTafsiliTitle: partners.find(partner => partner.code === ownerCode)?.title,
              unpaidCapital,
              sharePremium,
              statutoryReserveAmount,
              optionalReserveAmount: optionalReserve
            });
        await postAccountingEntriesWithTreasurySync(journal);

        if (isCapitalIncreaseEvent || isCapitalDecreaseEvent) {
          const sign = isCapitalIncreaseEvent ? 1 : -1;
          const paidAmount = isCapitalIncreaseEvent ? eventAmount + sharePremium - unpaidCapital : eventAmount;
          const updatedProfile = {
            ...profile,
            registeredCapital: profile.registeredCapital + sign * eventAmount,
            issuedShares: profile.legalForm === 'joint_stock'
              ? (profile.issuedShares || 0) + sign * shareCount
              : profile.issuedShares,
            updatedAt: new Date().toISOString(),
            version: (profile.version || 0) + 1
          };
          const shareAllocations = profile.legalForm === 'joint_stock' && isCapitalIncreaseEvent
            ? new Map(Object.entries(issuedSharesByOwner))
            : new Map<string, number>();
          const updatedPositions = positions.map(position => {
            const allocatedShares = shareAllocations.get(position.ownerTafsiliCode) || 0;
            const affectedOwner = isCapitalIncreaseEvent && profile.legalForm === 'joint_stock'
              ? allocatedShares > 0
              : position.ownerTafsiliCode === ownerCode;
            const positionCapitalChange = profile.legalForm === 'joint_stock' && isCapitalIncreaseEvent
              ? allocatedShares * (profile.nominalShareValue || 0)
              : affectedOwner ? eventAmount : 0;
            const positionUnpaidCapital = isCapitalIncreaseEvent
              ? profile.legalForm === 'joint_stock'
                ? unpaidCapital * allocatedShares / shareCount
                : affectedOwner ? unpaidCapital : 0
              : 0;
            const nextShares = (Number(position.shareCount) || 0) +
              (profile.legalForm === 'joint_stock' && isCapitalIncreaseEvent
                ? allocatedShares
                : affectedOwner ? sign * shareCount : 0);
            const nextCommitted = position.committedCapital + (affectedOwner ? sign * positionCapitalChange : 0);
            const paidChange = isCapitalIncreaseEvent
              ? Math.max(0, positionCapitalChange - positionUnpaidCapital)
              : sourceAccount === '30104' ? 0 : positionCapitalChange;
            const nextPaid = position.paidCapital + (affectedOwner ? sign * paidChange : 0);
            return {
              ...position,
              shareCount: profile.legalForm === 'joint_stock' ? nextShares : position.shareCount,
              ownershipPercent: profile.legalForm === 'joint_stock' && updatedProfile.issuedShares
                ? nextShares / updatedProfile.issuedShares * 100
                : updatedProfile.registeredCapital > 0 ? nextCommitted / updatedProfile.registeredCapital * 100 : 0,
              committedCapital: nextCommitted,
              paidCapital: nextPaid,
              effectiveDate: eventDate,
              version: (position.version || 0) + 1
            };
          });
          if (isCapitalIncreaseEvent && profile.legalForm !== 'joint_stock' &&
            !positions.some(position => position.ownerTafsiliCode === ownerCode)) {
            const recipient = partners.find(partner => partner.code === ownerCode);
            if (!recipient) throw new Error('شریک دریافت‌کننده سرمایه یافت نشد.');
            updatedPositions.push({
              id: uuidv4(), tenantId, ownerTafsiliCode: recipient.code, ownerName: recipient.title,
              shareCount: undefined,
              effectiveDate: eventDate, ownershipPercent: eventAmount / updatedProfile.registeredCapital * 100,
              committedCapital: eventAmount, paidCapital: Math.max(0, paidAmount - sharePremium), version: 1
            });
            updatedPositions.forEach(position => {
              position.ownershipPercent = position.committedCapital / updatedProfile.registeredCapital * 100;
            });
          }
          if (updatedPositions.some(position => position.paidCapital > position.committedCapital || position.committedCapital < 0)) {
            throw new Error('مبلغ تغییر سرمایه با تعهد یا پرداخت ثبت‌شده شریک سازگار نیست.');
          }
          await saveEquityRecord('equityCompanyProfiles', updatedProfile);
          for (const position of updatedPositions) await saveEquityRecord('equityOwnershipPositions', position);
          setProfile(updatedProfile);
          setPositions(updatedPositions);
        }

        await createEvent(eventType, {
          amount: eventAmountToPost,
          sourceAccountCode: sourceAccount,
          sourceBankAccountId: selectedTreasuryAccount?.id,
          sourceBankAccountName: selectedTreasuryAccount?.bankName,
          ownerCode,
          shareCount,
          issuedSharesByOwner: isCapitalIncreaseEvent && profile.legalForm === 'joint_stock' ? issuedSharesByOwner : undefined,
          unpaidCapital,
          sharePremium,
          statutoryReserveAmount,
          optionalReserve
        }, `DOC-EQT-${eventId}`);
        setMessage(
          selectedTreasuryAccount
            ? `سند دوبل رویداد ثبت و موجودی ${sourceAccount === '10101' ? 'صندوق' : 'حساب بانکی'} «${selectedTreasuryAccount.bankName}» به‌طور خودکار به‌روزرسانی شد.`
            : 'رویداد سرمایه و سند دوبل متناظر در دفتر کل ثبت شد.'
        );
      } else if (isOwnershipTransferEvent) {
        const recipient = {
          ownerTafsiliCode: transferToCode,
          ownerName: partners.find(partner => partner.code === transferToCode)?.title || ''
        };
        const transferred = profile.legalForm === 'joint_stock'
          ? transferShares(positions, ownerCode, recipient, shareCount, eventDate)
          : transferPartnershipInterest(positions, ownerCode, recipient, interestPercent, eventDate);
        const totalShares = transferred.reduce((total, position) => total + (Number(position.shareCount) || 0), 0);
        const nextPositions = transferred.map(position => ({
          ...position,
          ownershipPercent: profile.legalForm === 'joint_stock'
            ? totalShares ? (Number(position.shareCount) || 0) / totalShares * 100 : 0
            : position.ownershipPercent,
          tenantId,
          version: (position.version || 0) + 1,
          updatedAt: new Date().toISOString()
        }));
        for (const position of nextPositions) await saveEquityRecord('equityOwnershipPositions', position);
        setPositions(nextPositions.filter(position =>
          (Number(position.shareCount) || 0) > 0 || position.committedCapital > 0
        ));
        await createEvent(eventType, {
          fromOwnerCode: ownerCode,
          toOwnerCode: transferToCode,
          shareCount: profile.legalForm === 'joint_stock' ? shareCount : undefined,
          ownershipPercent: profile.legalForm === 'joint_stock' ? undefined : interestPercent,
          considerationAmount: eventAmount,
          companyCapitalChanged: false
        });
      }
      setMessage('رویداد با مرجع مصوبه ثبت شد و داده‌ها برای همگام‌سازی آفلاین آماده‌اند.');
      setEventAmount(0);
      setApprovalReference('');
    } catch (postError) {
      setError(postError instanceof Error ? postError.message : String(postError));
    }
  };

  const rightsEntitlements = profile?.legalForm === 'joint_stock' && shareCount > 0
    ? (() => {
        try { return calculateRightsEntitlements(positions, shareCount); } catch { return []; }
      })()
    : [];

  if (loading || !profile) {
    return (
      <div className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-6 text-sm text-[var(--habino-ink-muted)]">
        در حال بارگذاری دفتر سرمایه...
      </div>
    );
  }

  return (
    <div id="equity-capital-management" className="space-y-6 text-[var(--habino-ink)]" dir="rtl">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-[var(--habino-ink)]">سرمایه و حقوق صاحبان سهام</h2>
          <p className="mt-1 text-sm text-[var(--habino-ink-muted)]">پروفایل حقوقی، دفتر مالکیت تاریخ‌دار و اسناد مصوب</p>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] px-4 py-2.5 sm:justify-start">
          <span className="text-xs font-medium text-[var(--habino-ink-muted)]">سرمایه ثبت‌شده</span>
          <span className="text-sm font-bold tabular-nums text-[var(--habino-ink)]">{formatCurrency(profile.registeredCapital, settings.currency)}</span>
        </div>
      </header>

      <nav role="tablist" aria-label="بخش‌های سرمایه و شرکا" className="-mb-px flex min-w-0 gap-1 overflow-x-auto border-b border-[var(--habino-border)]">
        {([
          ['profile', 'مشخصات شرکت'], ['ownership', 'دفتر مالکیت'], ['assets', 'دارایی‌های ثابت'], ['events', 'رویدادها و اسناد']
        ] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={activeTab === id} tabIndex={activeTab === id ? 0 : -1} onClick={() => setActiveTab(id)}
            className={`shrink-0 rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--habino-accent)] ${activeTab === id ? 'border-[var(--habino-accent)] text-[var(--habino-accent)]' : 'border-transparent text-[var(--habino-ink-muted)] hover:text-[var(--habino-accent)]'}`}>
            {label}
          </button>
        ))}
      </nav>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/40 p-3 text-sm text-rose-800 dark:text-rose-200">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 p-3 text-sm text-emerald-800 dark:text-emerald-200">{message}</div>}

      {activeTab === 'profile' && (
        <section className="w-full space-y-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 shadow-xs sm:p-5">
          <h2 className="text-base font-bold text-[var(--habino-ink)]">مشخصات شرکت و طبقه‌بندی سرمایه</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label className="space-y-1 text-xs font-medium text-[var(--habino-ink)]">قالب حقوقی
              <select value={profile.legalForm} onChange={event => setProfile({ ...profile, legalForm: event.target.value as EquityCompanyProfile['legalForm'] })} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm">
                <option value="joint_stock">سهامی</option>
                <option value="limited_liability">با مسئولیت محدود</option>
                <option value="general_partnership">تضامنی</option>
                <option value="other">سایر</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-[var(--habino-ink)]">تاریخ اثر
              <input value={profile.effectiveDate} onChange={event => setProfile({ ...profile, effectiveDate: event.target.value })} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm" />
            </label>
            <label className="space-y-1 text-xs font-medium text-[var(--habino-ink)]">
              <span className="flex items-center gap-1">سرمایه ثبت‌شده
                <FieldHelpTooltip content="مبلغ سرمایه قانونی ثبت‌شده شرکت را وارد کنید؛ مانده سرمایه شرکا در دفتر کل مستقل و بر پایه اسناد مصوب ثبت می‌شود." />
              </span>
              <input type="number" min="0" value={profile.registeredCapital} onChange={event => setProfile({ ...profile, registeredCapital: Number(event.target.value) })} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" />
            </label>
            {profile.legalForm === 'joint_stock' && <>
              <label className="space-y-1 text-xs font-medium text-[var(--habino-ink)]">کل سهام مصوب
                <input type="number" min="1" step="1" value={profile.authorizedShares || ''} onChange={event => setProfile({ ...profile, authorizedShares: Number(event.target.value) })} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[var(--habino-ink)]">سهام صادرشده
                <input type="number" min="1" step="1" value={profile.issuedShares || ''} onChange={event => setProfile({ ...profile, issuedShares: Number(event.target.value) })} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[var(--habino-ink)]">ارزش اسمی هر سهم
                <input type="number" min="1" value={profile.nominalShareValue || ''} onChange={event => setProfile({ ...profile, nominalShareValue: Number(event.target.value) })} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" />
              </label>
            </>}
          </div>
          <button type="button" onClick={() => void saveCompanyProfile()} className="rounded-md bg-[var(--habino-accent)] px-4 py-2 text-sm font-bold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] cursor-pointer">ذخیره پروفایل شرکت</button>
          <div className="grid gap-4 border-t border-[var(--habino-border)] pt-4 lg:grid-cols-2">
            <div className="space-y-3">
              <label className="block space-y-1 text-xs text-[var(--habino-ink)]">مرجع مدرک ثبتی/مصوبه افتتاحیه
                <input value={openingApprovalReference} onChange={event => setOpeningApprovalReference(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm" />
              </label>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => void postOpeningCapitalJournal()} className="rounded-md bg-[var(--habino-accent)] px-4 py-2 text-sm font-bold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] cursor-pointer">ثبت سند طبقه‌بندی سرمایه افتتاحیه</button>
                <FieldHelpTooltip content="این سند دارایی را دوباره ثبت نمی‌کند؛ ۳۰۱۰۳ را به سرمایه مستند شرکا منتقل و تعهد پرداخت‌نشده را در ۳۰۱۰۴ نگه می‌دارد." />
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-[var(--habino-border)] p-3 sm:p-4">
              {(() => {
                const bal30103 = equityAccountBalance('30103');
                const abs30103 = Math.abs(bal30103);
                if (abs30103 <= 0.01) {
                  return (
                    <p className="rounded-md bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                      حساب واسط تراز افتتاحیه (۳۰۱۰۳) کاملاً صفر و طبقه‌بندی شده است.
                    </p>
                  );
                }
                return (
                  <div className="rounded-md bg-amber-50 border border-amber-200 dark:bg-amber-950/40 dark:border-amber-800 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                      <span>
                        {bal30103 > 0
                          ? 'مانده بستانکار ۳۰۱۰۳ (مازاد دارایی‌ها بر بدهی‌ها و سرمایه ثبت‌شده):'
                          : 'مانده بدهکار ۳۰۱۰۳ (کسری / زیان احتمالی انتقالی دوره قبل):'}
                      </span>
                      <span className="font-mono tabular-nums">{formatCurrency(abs30103, settings.currency)}</span>
                    </div>
                    <p className="text-[11px] leading-5 text-amber-800 dark:text-amber-300">
                      {bal30103 > 0
                        ? 'طبق استاندارد حسابداری، مابه‌التفاوت مانده‌های اول دوره (نقد، بانک، انبار و طلب مشتریان منهای بدهی تأمین‌کنندگان) پس از ثبت سرمایه شرکا، به‌عنوان سود انباشته دوره قبل (۳۰۲۰۱) یا اندوخته مصوب طبقه‌بندی می‌شود.'
                        : 'طبق استاندارد حسابداری، کسری مانده خالص اول دوره (فزونی بدهی‌ها و سرمایه ثبت‌شده بر دارایی‌ها) به حساب سود (زیان) انباشته دوره قبل (۳۰۲۰۱ بدهکار) منتقل می‌شود.'}
                    </p>
                  </div>
                );
              })()}
              <label className="block space-y-1 text-xs text-[var(--habino-ink)]">
                <span className="flex items-center gap-1">حساب طبقه‌بندی باقیمانده
                  <FieldHelpTooltip content="حساب مقصد را فقط بر اساس مدرک یا مصوبه پشتیبان انتخاب کنید؛ مانده ۳۰۱۰۳ به‌خودی‌خود سرمایه شریک نیست." />
                </span>
                <select value={classificationAccountCode} onChange={event => setClassificationAccountCode(event.target.value as typeof classificationAccountCode)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm">
                  <option value="30201">سود (زیان) انباشته دوره قبل (۳۰۲۰۱)</option>
                  <option value="30301">مازاد تجدید ارزیابی مستند (۳۰۳۰۱)</option>
                  <option value="30401">اندوخته قانونی مصوب (۳۰۴۰۱)</option>
                  <option value="30402">اندوخته اختیاری مصوب (۳۰۴۰۲)</option>
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void classifyOpeningEquityBalance()} className="rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] px-4 py-2 text-sm font-bold text-[var(--habino-ink)] hover:bg-[var(--habino-accent-soft)] cursor-pointer">طبقه‌بندی مانده باقیمانده</button>
                {Math.abs(equityAccountBalance('30103')) > 0.01 && (
                  <button
                    type="button"
                    onClick={() => void classifyOpeningEquityBalance('30201')}
                    className="rounded-md bg-[var(--habino-accent)] px-4 py-2 text-sm font-bold text-[var(--habino-accent-contrast)] hover:bg-[var(--habino-accent-hover)] cursor-pointer"
                  >
                    {equityAccountBalance('30103') > 0
                      ? 'بستن باقیمانده به سود انباشته (۳۰۲۰۱)'
                      : 'بستن باقیمانده به زیان انباشته (۳۰۲۰۱)'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'assets' && (
        <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
          <form onSubmit={event => void postFixedAssetOpening(event)} className="space-y-3 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 shadow-xs sm:p-5">
            <h2 className="text-base font-bold text-[var(--habino-ink)]">ثبت دارایی ثابت افتتاحیه</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">شناسه دارایی<input required value={assetTag} onChange={event => setAssetTag(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">عنوان دارایی<input required value={assetTitle} onChange={event => setAssetTitle(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">طبقه‌بندی
                <select value={assetClass} onChange={event => {
                  const nextClass = event.target.value as FixedAssetClass;
                  setAssetClass(nextClass);
                  if (nextClass === 'land') setAssetDepreciationMethod('none');
                  else if (assetDepreciationMethod === 'none') setAssetDepreciationMethod('straight_line');
                }} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm">
                  <option value="land">زمین</option><option value="building">ساختمان</option>
                  <option value="machinery">ماشین‌آلات</option><option value="equipment">تجهیزات</option>
                  <option value="furniture">اثاثه</option><option value="vehicle">وسایط نقلیه</option><option value="other">سایر</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">تاریخ تحصیل<input required value={assetAcquisitionDate} onChange={event => setAssetAcquisitionDate(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">تاریخ آماده بهره‌برداری<input required value={assetInServiceDate} onChange={event => setAssetInServiceDate(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">بهای ناخالص<input type="number" min="1" value={assetGrossCost || ''} onChange={event => setAssetGrossCost(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">استهلاک انباشته تا تاریخ افتتاحیه<input type="number" min="0" value={assetAccumulatedDepreciation} onChange={event => setAssetAccumulatedDepreciation(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">ارزش اسقاط<input type="number" min="0" value={assetResidualValue} onChange={event => setAssetResidualValue(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">روش استهلاک
                <select value={assetDepreciationMethod} onChange={event => setAssetDepreciationMethod(event.target.value as FixedAssetRecord['depreciationMethod'])} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm">
                  <option value="none">بدون استهلاک</option><option value="straight_line">خط مستقیم</option>
                  <option value="declining_balance">مانده نزولی</option><option value="units_of_production">کارکرد تولید</option>
                </select>
              </label>
              {assetDepreciationMethod !== 'none' && <label className="space-y-1 text-xs text-[var(--habino-ink)]">عمر مفید (ماه)<input type="number" min="1" step="1" value={assetUsefulLifeMonths || ''} onChange={event => setAssetUsefulLifeMonths(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>}
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">مرجع مالکیت/ارزش‌گذاری<input required value={assetValuationReference} onChange={event => setAssetValuationReference(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
            </div>
            <button type="submit" className="rounded-md bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] px-4 py-2 text-sm font-bold text-[var(--habino-accent-contrast)] cursor-pointer">ثبت دارایی و سند افتتاحیه</button>
            <p className="text-[11px] leading-5 text-[var(--habino-ink-muted)]">زمین به‌صورت پیش‌فرض مستهلک نمی‌شود. بهای ناخالص و استهلاک انباشته جدا ثبت می‌شوند؛ ارزش دفتری خالص نباید از ارزش اسقاط کمتر شود.</p>
          </form>
          <div className="space-y-3">
            <h2 className="text-base font-bold text-[var(--habino-ink)]">رجیستر دارایی‌های افتتاحیه</h2>
            {fixedAssets.length === 0 && <p className="rounded-2xl border border-dashed border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-sm text-[var(--habino-ink-muted)]">دارایی ثابتی ثبت نشده است.</p>}
            {fixedAssets.map(asset => <article key={asset.id} className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-xs shadow-xs">
              <div className="flex justify-between gap-3"><strong className="text-[var(--habino-ink)]">{asset.assetTag} • {asset.title}</strong><span className="text-[var(--habino-ink-muted)]">{asset.assetClass}</span></div>
              <div className="mt-1 text-[var(--habino-ink-muted)]">بهای ناخالص <span className="tabular-nums text-[var(--habino-ink)]">{formatCurrency(asset.grossCost, settings.currency)}</span> • استهلاک <span className="tabular-nums text-[var(--habino-ink)]">{formatCurrency(asset.accumulatedDepreciation, settings.currency)}</span></div>
              <div className="mt-1 font-mono text-[var(--habino-ink-muted)]">{asset.journalDocumentNumber}</div>
            </article>)}
          </div>
        </section>
      )}

      {activeTab === 'ownership' && (
        <section className="space-y-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 shadow-xs sm:p-5">
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-2 text-xs text-[var(--habino-ink-muted)]">تاریخ اثر
              <input value={ownershipEffectiveDate} onChange={event => setOwnershipEffectiveDate(event.target.value)} className="rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm" />
            </label>
            <input value={newPartnerTitle} onChange={event => setNewPartnerTitle(event.target.value)} placeholder="نام شریک جدید" className="min-w-48 rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm" />
            <button type="button" onClick={createTenantPartner} className="rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] px-3 py-2 text-sm text-[var(--habino-ink)] hover:border-[var(--habino-accent)] cursor-pointer">تعریف شریک این مستأجر</button>
            <select value={ownerCode} onChange={event => setOwnerCode(event.target.value)} className="min-w-56 rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] p-2 text-sm">
              <option value="">انتخاب شریک ثبت‌شده در تفصیلی‌ها</option>
              {partners.filter(partner => !positions.some(position => position.ownerTafsiliCode === partner.code)).map(partner => <option key={partner.id} value={partner.code}>{partner.code} - {partner.title}</option>)}
            </select>
            <button type="button" onClick={addPartnerPosition} className="rounded-md border border-[var(--habino-accent)] px-3 py-2 text-sm font-semibold text-[var(--habino-accent)] hover:bg-[var(--habino-accent-soft)] cursor-pointer">افزودن مالک</button>
          </div>
          <div className="equity-table-wrap overflow-x-auto rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)]">
            <table className="w-full min-w-[760px] text-right text-xs">
              <thead className="bg-[var(--habino-surface-secondary)] text-[var(--habino-ink-muted)]"><tr><th className="p-2.5">شریک</th>{profile.legalForm === 'joint_stock' && <th className="p-2.5">تعداد سهام</th>}<th className="p-2.5">درصد مالکیت</th><th className="p-2.5">تعهد سرمایه</th><th className="p-2.5">پرداخت‌شده</th></tr></thead>
              <tbody>{positions.map(position => <tr key={position.id} className="border-t border-[var(--habino-border)]">
                <td className="p-2.5 text-[var(--habino-ink)]">{position.ownerName} <span className="text-[var(--habino-ink-muted)]">({position.ownerTafsiliCode})</span></td>
                {profile.legalForm === 'joint_stock' && <td className="p-2"><input type="number" min="0" step="1" value={position.shareCount || 0} onChange={event => updatePosition(position.id, 'shareCount', event.target.value)} className="w-28 rounded border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-1 tabular-nums" /></td>}
                <td className="p-2"><input type="number" min="0" max="100" step="0.000001" value={position.ownershipPercent} onChange={event => updatePosition(position.id, 'ownershipPercent', event.target.value)} className="w-28 rounded border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-1 tabular-nums" /></td>
                <td className="p-2"><input type="number" min="0" value={position.committedCapital} onChange={event => updatePosition(position.id, 'committedCapital', event.target.value)} className="w-32 rounded border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-1 tabular-nums" /></td>
                <td className="p-2"><input type="number" min="0" value={position.paidCapital} onChange={event => updatePosition(position.id, 'paidCapital', event.target.value)} className="w-32 rounded border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-1 tabular-nums" /></td>
              </tr>)}</tbody>
            </table>
          </div>
          <button type="button" onClick={() => void saveOwnershipSnapshot()} className="rounded-md bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] px-4 py-2 text-sm font-bold text-[var(--habino-accent-contrast)] cursor-pointer">اعتبارسنجی و ذخیره snapshot</button>
          {profile.legalForm === 'joint_stock' && rightsEntitlements.length > 0 && <p className="text-xs text-[var(--habino-ink-muted)]">حق تقدم بر پایه تعداد سهام فعلی برای {shareCount.toLocaleString('fa-IR')} سهم جدید: {rightsEntitlements.map(item => `${item.ownerTafsiliCode}: ${item.entitledShares.toLocaleString('fa-IR')}`).join('، ')}</p>}
          <p className="text-xs text-[var(--habino-ink-muted)]">
            استاندارد تفکیک نقش: تفصیلی شرکا مخصوص روابط مالکانه‌ای و سرمایه (۳۰۱۰۱، ۳۰۱۰۲، ۳۰۱۰۴) است و با طرف‌حساب‌های تجاری فروش/خرید (مشتریان و تأمین‌کنندگان) تداخل ندارد.
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-300">ورود/خروج شریک یا تغییر درصد در شرکت‌های غیرسهامی باید با قرارداد و مصوبه معتبر ثبت شود؛ سرقفلی یا ارزش‌گذاری روز به‌صورت خودکار برآورد نمی‌شود.</p>
        </section>
      )}

      {activeTab === 'events' && (
        <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
          <form onSubmit={event => void postSelectedEvent(event)} className="space-y-3 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 shadow-xs sm:p-5">
            <h2 className="text-base font-bold text-[var(--habino-ink)]">ثبت رویداد مصوب</h2>
            <p className="rounded-md border border-[var(--habino-accent)]/30 bg-[var(--habino-accent-soft)] px-3 py-2 text-[11px] leading-5 text-[var(--habino-ink)]">
              با تکمیل همین یک فرم ساده، سند دوبل متوازن به‌طور خودکار در دفتر کل ثبت و موجودی صندوق یا حساب بانکی انتخاب‌شده هم‌زمان به‌روزرسانی می‌شود.
            </p>
            <label className="block space-y-1 text-xs text-[var(--habino-ink)]">نوع رویداد
              <select value={eventType} onChange={event => setEventType(event.target.value as EquityOperationType)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm">
                {Object.entries(EVENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                <option value="share_transfer">نقل‌وانتقال سهام میان مالکان</option>
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">تاریخ اثر<input value={eventDate} onChange={event => setEventDate(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
              {eventType === 'profit_appropriation' && <>
                <label className="space-y-1 text-xs text-[var(--habino-ink)]">از تاریخ<input value={profitPeriodStart} onChange={event => setProfitPeriodStart(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
                <label className="space-y-1 text-xs text-[var(--habino-ink)]">تا تاریخ<input value={profitPeriodEnd} onChange={event => setProfitPeriodEnd(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
              </>}
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">{eventType === 'profit_appropriation' ? 'سود خالص محاسبه‌شده' : 'مبلغ / بهای معامله'}
                <input type="number" min="0" readOnly={eventType === 'profit_appropriation'} value={eventType === 'profit_appropriation' ? calculatedPeriodProfit : eventAmount} onChange={event => setEventAmount(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" />
              </label>
              <label className="space-y-1 text-xs text-[var(--habino-ink)]">شماره مصوبه یا مدرک<input required value={approvalReference} onChange={event => setApprovalReference(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm" /></label>
              {(isCapitalIncreaseEventType(eventType) || isCapitalDecreaseEventType(eventType) || eventType === 'dividend_payment') && <label className="space-y-1 text-xs text-[var(--habino-ink)]">حساب منبع/تسویه<select value={sourceAccount} onChange={event => setSourceAccount(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm">{JOURNAL_ACCOUNTS.filter(account => !isCapitalIncreaseEventType(eventType) || account.code !== '30104').map(account => <option key={account.code} value={account.code}>{account.code} - {account.title}</option>)}</select></label>}
              {(isCapitalIncreaseEventType(eventType) || isCapitalDecreaseEventType(eventType) || eventType === 'dividend_payment') && (sourceAccount === '10101' || sourceAccount === '10102') && (
                <label className="space-y-1 text-xs text-[var(--habino-ink)]">
                  {sourceAccount === '10101' ? 'انتخاب صندوق مشخص *' : 'انتخاب حساب بانکی مشخص *'}
                  <select
                    value={selectedBankAccountId}
                    onChange={event => setSelectedBankAccountId(event.target.value)}
                    className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm"
                  >
                    <option value="">
                      {matchingTreasuryAccounts.length === 0
                        ? (sourceAccount === '10101' ? 'صندوقی تعریف نشده است' : 'حساب بانکی تعریف نشده است')
                        : 'انتخاب حساب در خزانه...'}
                    </option>
                    {matchingTreasuryAccounts.map(account => (
                      <option key={account.id} value={account.id}>
                        {account.bankName}{account.accountNumber ? ` (${account.accountNumber})` : ''} — موجودی: {formatCurrency(account.balance, settings.currency)}
                      </option>
                    ))}
                  </select>
                  {sourceAccount === '10102' && matchingTreasuryAccounts.filter(account => account.id === selectedBankAccountId).map(account => (
                    <span key={account.id} className="mt-1 flex items-center gap-2 text-[10px] text-[var(--habino-ink-muted)]">
                      <BankLogo bankName={account.bankName} />
                      <span>{account.bankName} — {account.accountNumber || 'بدون شماره'}</span>
                    </span>
                  ))}
                  {matchingTreasuryAccounts.length === 0 && (
                    <span className="block text-[11px] text-rose-600 dark:text-rose-400">
                      ابتدا در بخش «بانک‌ها و صندوق» یک {sourceAccount === '10101' ? 'صندوق' : 'حساب بانکی'} ایجاد کنید.
                    </span>
                  )}
                </label>
              )}
              {(isCapitalIncreaseEventType(eventType) && profile.legalForm !== 'joint_stock' || isCapitalDecreaseEventType(eventType) || eventType === 'dividend_payment') && <label className="space-y-1 text-xs text-[var(--habino-ink)]">شریک مرتبط<select value={ownerCode} onChange={event => setOwnerCode(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm"><option value="">انتخاب شریک</option>{(isCapitalIncreaseEventType(eventType) ? partners : positions).map(position => <option key={position.id} value={'code' in position ? position.code : position.ownerTafsiliCode}>{'title' in position ? position.title : position.ownerName}</option>)}</select></label>}
              {profile.legalForm === 'joint_stock' && (isCapitalIncreaseEventType(eventType) || isCapitalDecreaseEventType(eventType) || eventType === 'share_transfer' || eventType === 'partner_exit') && <label className="space-y-1 text-xs text-[var(--habino-ink)]">تعداد سهام<input type="number" min="1" step="1" value={shareCount || ''} onChange={event => setShareCount(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>}
              {profile.legalForm === 'joint_stock' && isCapitalIncreaseEventType(eventType) && <div className="sm:col-span-2 space-y-2 border-t border-[var(--habino-border)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-xs text-[var(--habino-ink)]">تخصیص سهام مصوب جدید به هر شریک</strong>
                  <button type="button" onClick={() => {
                    try {
                      setIssuedSharesByOwner(Object.fromEntries(allocateWholeShareRights(positions, shareCount).map(item => [item.ownerTafsiliCode, item.entitledShares])));
                    } catch (allocationError) {
                      setError(allocationError instanceof Error ? allocationError.message : String(allocationError));
                    }
                  }} className="rounded border border-[var(--habino-accent)] px-2.5 py-1 text-[11px] text-[var(--habino-accent)] cursor-pointer">
                    پیشنهاد بر پایه حق تقدم
                  </button>
                </div>
                {positions.map(position => <label key={position.id} className="flex items-center justify-between gap-3 text-xs text-[var(--habino-ink-muted)]">
                  <span>{position.ownerName} (<span className="tabular-nums">{position.ownershipPercent.toLocaleString('fa-IR')}</span>٪)</span>
                  <input type="number" min="0" step="1" value={issuedSharesByOwner[position.ownerTafsiliCode] || 0}
                    onChange={event => setIssuedSharesByOwner(current => ({ ...current, [position.ownerTafsiliCode]: Number(event.target.value) }))}
                    className="w-28 rounded border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-1.5 text-sm tabular-nums" />
                </label>)}
                <p className="text-[11px] text-[var(--habino-ink-muted)]">پیشنهاد حق تقدم صرفاً مبنای تناسبی است؛ تعداد نهایی باید با پذیره‌نویسی و مصوبه شرکت تطبیق داده شود.</p>
              </div>}
              {profile.legalForm !== 'joint_stock' && (eventType === 'share_transfer' || eventType === 'partner_exit') && <label className="space-y-1 text-xs text-[var(--habino-ink)]">درصد سهم‌الشرکه‌ی انتقالی<input type="number" min="0.000001" max="100" step="0.000001" value={interestPercent || ''} onChange={event => setInterestPercent(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>}
              {isCapitalIncreaseEventType(eventType) && <>
                <label className="space-y-1 text-xs text-[var(--habino-ink)]">تعهد پرداخت‌نشده<input type="number" min="0" value={unpaidCapital} onChange={event => setUnpaidCapital(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>
                <label className="space-y-1 text-xs text-[var(--habino-ink)]">صرف سهام<input type="number" min="0" value={sharePremium} onChange={event => setSharePremium(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>
              </>}
              {eventType === 'capital_decrease' && <label className="space-y-1 text-xs text-[var(--habino-ink)]">روش کاهش سرمایه<select value={sourceAccount} onChange={event => setSourceAccount(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm"><option value="10102">بازپرداخت نقدی از بانک</option><option value="30102">انتقال به حساب جاری شریک</option><option value="30104">ابطال تعهد پرداخت‌نشده</option></select></label>}
              {eventType === 'profit_appropriation' && <label className="space-y-1 text-xs text-[var(--habino-ink)]">اندوخته اختیاری<input type="number" min="0" value={optionalReserve} onChange={event => setOptionalReserve(Number(event.target.value))} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm tabular-nums" /></label>}
              {(eventType === 'share_transfer' || eventType === 'partner_exit') && <>
                <label className="space-y-1 text-xs text-[var(--habino-ink)]">انتقال‌دهنده<select value={ownerCode} onChange={event => setOwnerCode(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm"><option value="">انتخاب فروشنده</option>{positions.map(position => <option key={position.id} value={position.ownerTafsiliCode}>{position.ownerName}</option>)}</select></label>
                <label className="space-y-1 text-xs text-[var(--habino-ink)]">گیرنده<select value={transferToCode} onChange={event => setTransferToCode(event.target.value)} className="w-full rounded-md border border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] p-2 text-sm"><option value="">انتخاب خریدار</option>{partners.filter(partner => partner.code !== ownerCode).map(partner => <option key={partner.id} value={partner.code}>{partner.title}</option>)}</select></label>
              </>}
            </div>
            <button type="submit" className="rounded-md bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] px-4 py-2 text-sm font-bold text-[var(--habino-accent-contrast)] cursor-pointer">ثبت رویداد و سند</button>
            <p className="text-[11px] leading-5 text-[var(--habino-ink-muted)]">نقل‌وانتقال سهام بین مالکان فقط دفتر مالکیت را تغییر می‌دهد و سند شرکت ایجاد نمی‌کند. ارزش‌گذاری، ورود/خروج شریک و آثار سرقفلی نیازمند روش مصوب و ارزیابی مستند است.</p>
          </form>
          <div className="space-y-3">
            <h2 className="text-base font-bold text-[var(--habino-ink)]">آخرین رویدادها</h2>
            {events.length === 0 && <p className="rounded-2xl border border-dashed border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-sm text-[var(--habino-ink-muted)]">رویدادی ثبت نشده است.</p>}
            {events.map(item => <article key={item.id} className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)] p-4 text-xs shadow-xs">
              <div className="flex justify-between gap-3"><strong className="text-[var(--habino-ink)]">{EVENT_LABELS[item.eventType as keyof typeof EVENT_LABELS] || item.eventType}</strong><span className="text-[var(--habino-ink-muted)]">{item.effectiveDate}</span></div>
              <div className="mt-1 text-[var(--habino-ink-muted)]">{item.approvalReference || 'بدون مرجع'}</div>
              {typeof item.payload?.sourceBankAccountName === 'string' && item.payload.sourceBankAccountName && (
                <div className="mt-1 text-[var(--habino-accent)]">حساب خزانه (بانک/صندوق): {item.payload.sourceBankAccountName}</div>
              )}
              {item.journalDocumentNumber && <div className="mt-1 font-mono text-[var(--habino-ink-muted)]">{item.journalDocumentNumber}</div>}
              <div className="mt-1 text-[var(--habino-accent)] font-semibold">{item.status === 'posted' ? 'ثبت‌شده' : item.status}</div>
            </article>)}
          </div>
        </section>
      )}
    </div>
  );
};