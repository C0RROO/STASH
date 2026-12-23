// Каталог категорий расходов и доходов: иконки Lucide, подписи, оттенки.

export const EXPENSE_CATEGORIES = [
  { id: 'food', label: 'Продукты', icon: 'shopping-basket', tone: 'income' },
  { id: 'cafe', label: 'Кафе и еда', icon: 'coffee', tone: 'bills' },
  { id: 'transport', label: 'Транспорт', icon: 'bus', tone: 'savings' },
  { id: 'home', label: 'Жильё', icon: 'house', tone: 'income' },
  { id: 'bills', label: 'Связь и ЖКХ', icon: 'wifi', tone: 'bills' },
  { id: 'health', label: 'Здоровье', icon: 'heart-pulse', tone: 'expense' },
  { id: 'fun', label: 'Развлечения', icon: 'gamepad-2', tone: 'savings' },
  { id: 'clothes', label: 'Одежда', icon: 'shirt', tone: 'income' },
  { id: 'gifts', label: 'Подарки', icon: 'gift', tone: 'expense' },
  { id: 'travel', label: 'Поездки', icon: 'plane', tone: 'savings' },
  { id: 'kids', label: 'Дети и учёба', icon: 'graduation-cap', tone: 'bills' },
  { id: 'pets', label: 'Питомцы', icon: 'paw-print', tone: 'income' },
  { id: 'subscriptions', label: 'Подписки', icon: 'monitor', tone: 'bills' },
  { id: 'other', label: 'Другое', icon: 'package', tone: 'expense' },
];

export const INCOME_CATEGORIES = [
  { id: 'salary', label: 'Зарплата', icon: 'briefcase', tone: 'income' },
  { id: 'bonus', label: 'Премия', icon: 'award', tone: 'accent' },
  { id: 'side', label: 'Подработка', icon: 'laptop', tone: 'savings' },
  { id: 'gift-in', label: 'Подарок', icon: 'gift', tone: 'bills' },
  { id: 'other-in', label: 'Другое', icon: 'banknote', tone: 'income' },
];

const ALL = new Map([
  ...EXPENSE_CATEGORIES.map(c => [c.id, c]),
  ...INCOME_CATEGORIES.map(c => [c.id, c]),
  ['savings', { id: 'savings', label: 'Накопления', icon: 'piggy-bank', tone: 'savings' }],
  ['income', { id: 'income', label: 'Доход', icon: 'arrow-down-left', tone: 'income' }],
  ['correction', { id: 'correction', label: 'Корректировка', icon: 'rotate-ccw', tone: 'bills' }],
]);

export function category(id) {
  return ALL.get(id) || ALL.get('other');
}
