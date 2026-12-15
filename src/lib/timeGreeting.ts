export const getTimeOfDayGreeting = (hour: number): string => {
  const localHour = ((Math.floor(hour) % 24) + 24) % 24;
  if (localHour >= 5 && localHour < 12) return 'صبح به خیر';
  if (localHour >= 12 && localHour < 17) return 'ظهر به خیر';
  if (localHour >= 17 && localHour < 20) return 'عصر به خیر';
  return 'شب به خیر';
};
