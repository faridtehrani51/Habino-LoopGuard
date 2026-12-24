export const getTimeOfDayGreeting = (hour: number): string => {
  const localHour = ((Math.floor(hour) % 24) + 24) % 24;
  if (localHour >= 5 && localHour < 12) return 'صبح به خیر';
  if (localHour >= 12 && localHour < 17) return 'ظهر به خیر';
  if (localHour >= 17 && localHour < 20) return 'عصر به خیر';
  return 'شب به خیر';
};

export const getRoleAwareDashboardSubtitle = (
  role: string | undefined,
  hour: number
): string => {
  const localHour = ((Math.floor(hour) % 24) + 24) % 24;

  if (role === 'tenant_owner') {
    return localHour >= 20 || localHour < 5
      ? 'امشب گزارش تراز مالی، نقدینگی و عملکرد کسب‌وکارتان آماده بررسی است.'
      : 'امروز گزارش تراز مالی، نقدینگی و عملکرد کسب‌وکارتان آماده بررسی است.';
  }
  if (role === 'tenant_accountant') {
    return 'اسناد حسابداری، مغایرت‌گیری دفاتر و تراز دوره را اینجا مدیریت کنید.';
  }
  if (role === 'tenant_cashier') {
    return 'پنل صندوق و داشبورد فروش در اختیار شماست.';
  }
  if (role === 'tenant_inventory') {
    return 'وضعیت موجودی کالا، اقلام نیازمند شارژ و حواله‌های انبار امروز را بررسی کنید.';
  }
  if (role === 'tenant_auditor') {
    return 'محیط ممیزی فقط‌خواندنی برای بررسی اسناد، دفتر کل و تراز آزمایشی فعال است.';
  }
  return 'عملکرد امروز کار شما در دسترس است.';
};
