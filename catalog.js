const groups = {
  'Cigarettes': ['Cigarette Brand A – Regular', 'Cigarette Brand A – Menthol'],
  'Vape products': ['Vape Brand B – Standard Pod'],
  'Store supplies': ['Receipt Paper Rolls'],
};

const idFor = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
export const categories = Object.keys(groups).map(name => ({ id: idFor(name), name }));
export const products = categories.flatMap(category => groups[category.name].map(name => ({
  id: idFor(name), categoryId: category.id, name,
})));
