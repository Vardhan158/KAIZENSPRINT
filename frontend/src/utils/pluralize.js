export const formatCount = (count, singular = 'member', plural = 'members') => {
  const n = Number(count) || 0;
  return `${n} ${n === 1 ? singular : plural}`;
};
