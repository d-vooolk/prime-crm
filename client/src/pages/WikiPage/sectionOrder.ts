/**
 * Порядок разделов в карточке вики: сначала заполненные (в том числе «Общее», если в нём что-то есть),
 * потом пустые — каждый в исходном порядке. Открывается первый — то есть заполненный, если такой есть.
 */
export function orderSections<T>(items: T[], isFilled: (item: T) => boolean): T[] {
  return [...items.filter(isFilled), ...items.filter(i => !isFilled(i))];
}
