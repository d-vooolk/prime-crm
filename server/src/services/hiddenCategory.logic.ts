/** Имя скрытой категории, когда её название понадобилось новой: окончание id — чтобы не повторялось */
export function hiddenCategoryName(category: { id: string; name: string }): string {
  return `${category.name} (удалена, ${category.id.slice(-6)})`;
}
