import {defineArrayMember, defineField, defineType} from 'sanity'

const allergenOptions = ['celery', 'cereals containing gluten', 'crustaceans', 'eggs', 'fish', 'lupin', 'milk', 'molluscs', 'mustard', 'nuts', 'peanuts', 'sesame', 'soya', 'sulphites']

export const menuItem = defineType({
  name: 'menuItem',
  title: 'Menu item',
  type: 'document',
  fields: [
    defineField({name: 'published', title: 'Show on the website', type: 'boolean', initialValue: true}),
    defineField({name: 'name', title: 'Name', type: 'string', validation: (rule) => rule.required()}),
    defineField({name: 'slug', title: 'Slug', type: 'slug', options: {source: 'name'}, validation: (rule) => rule.required()}),
    defineField({
      name: 'sourceKey',
      title: 'Legacy catalogue key',
      type: 'string',
      description: 'Kept for dishes imported from the original menu. New dishes use their Sanity document ID automatically.',
      deprecated: {reason: 'New menu items no longer need this imported catalogue key.'},
      readOnly: true,
      hidden: ({value}) => value === undefined,
      initialValue: undefined,
    }),
    defineField({name: 'category', title: 'Category', type: 'reference', to: [{type: 'menuCategory'}], validation: (rule) => rule.required()}),
    defineField({
      name: 'description',
      title: 'One-line menu description',
      type: 'text',
      rows: 2,
      description: 'Shown directly beneath the item name on the public menu. Keep it factual, concise and on one line.',
      validation: (rule) => rule.required().max(180).custom((value) => !value || !/[\r\n]/.test(value) || 'Keep the description on one line.'),
    }),
    defineField({name: 'subheading', title: 'Subheading', type: 'string', description: 'Used for groups such as Whisky, Rum or House Wines.'}),
    defineField({name: 'image', title: 'Dish image', type: 'imageWithAlt'}),
    defineField({name: 'pricePence', title: 'Price in pennies', type: 'number', description: '1295 means £12.95. Leave empty when the price must not be published.', validation: (rule) => rule.integer().min(0)}),
    defineField({name: 'priceLabel', title: 'Optional public price label', type: 'string', description: 'For example “Market price” or “Ask the coast crew”.'}),
    defineField({name: 'hidePrice', title: 'Hide the price', type: 'boolean', initialValue: false}),
    defineField({name: 'isAlcoholic', title: 'Contains alcohol', type: 'boolean', initialValue: false}),
    defineField({name: 'isVegetarian', title: 'Vegetarian', type: 'boolean', initialValue: false}),
    defineField({name: 'isVegan', title: 'Vegan', type: 'boolean', initialValue: false}),
    defineField({
      name: 'dietaryReviewStatus',
      title: 'Dietary information status',
      type: 'string',
      options: {list: [
        {title: 'Confirmed by restaurant', value: 'confirmed'},
        {title: 'Needs restaurant confirmation', value: 'needs-review'},
      ], layout: 'radio'},
      initialValue: 'needs-review',
      validation: (rule) => rule.required(),
    }),
    defineField({name: 'dietaryNotes', title: 'Dietary notes', type: 'text', rows: 2}),
    defineField({name: 'allergens', title: 'Confirmed allergens', type: 'array', of: [defineArrayMember({type: 'string'})], options: {list: allergenOptions}}),
    defineField({
      name: 'allergenReviewStatus',
      title: 'Allergen declaration status',
      type: 'string',
      options: {list: [
        {title: 'Needs restaurant confirmation', value: 'needs-review'},
        {title: 'Confirmed allergens listed', value: 'confirmed'},
        {title: 'Confirmed: no regulated allergens declared', value: 'confirmed-none'},
      ], layout: 'radio'},
      initialValue: 'needs-review',
      validation: (rule) => rule.required(),
    }),
    defineField({name: 'allergenNotes', title: 'Allergen and cross-contamination notes', type: 'text', rows: 2}),
    defineField({
      name: 'allergenSource',
      title: 'Allergen evidence source',
      type: 'string',
      description: 'For example: signed recipe matrix v3, approved by the head chef.',
      hidden: ({parent}) => parent?.allergenReviewStatus === 'needs-review',
    }),
    defineField({
      name: 'allergenReviewedBy',
      title: 'Allergen declaration approved by',
      type: 'string',
      hidden: ({parent}) => parent?.allergenReviewStatus === 'needs-review',
    }),
    defineField({
      name: 'allergenReviewedAt',
      title: 'Allergen declaration approved at',
      type: 'datetime',
      hidden: ({parent}) => parent?.allergenReviewStatus === 'needs-review',
    }),
    defineField({name: 'spiceLevel', title: 'Spice level', type: 'string', options: {list: ['none', 'gentle', 'warm', 'medium', 'hot', 'aromatic']}}),
    defineField({name: 'available', title: 'Available', type: 'boolean', initialValue: true}),
    defineField({name: 'onlineOrdering', title: 'Allow online ordering', type: 'boolean', initialValue: true}),
    defineField({name: 'featured', title: 'Featured dish', type: 'boolean', initialValue: false}),
    defineField({name: 'displayOrder', title: 'Order within category', type: 'number', initialValue: 100, validation: (rule) => rule.required().integer().min(0)}),
  ],
  validation: (rule) => rule.custom((item) => {
    if (item?.onlineOrdering && (!Number.isSafeInteger(item.pricePence) || Number(item.pricePence) <= 0)) return 'Online-orderable items need a positive whole-penny price.'
    if (item?.isVegan && !item?.isVegetarian) return 'A vegan item must also be marked vegetarian.'
    if (item?.isAlcoholic && item?.onlineOrdering) return 'Alcoholic items are not available for online ordering.'
    if (item?.allergenReviewStatus === 'confirmed' && (!Array.isArray(item.allergens) || item.allergens.length === 0)) return 'List at least one allergen, or choose “Confirmed: no regulated allergens declared”.'
    if (item?.allergenReviewStatus === 'confirmed-none' && Array.isArray(item.allergens) && item.allergens.length > 0) return 'Remove listed allergens or choose “Confirmed allergens listed”.'
    if (item?.allergenReviewStatus !== 'needs-review' && (!item?.allergenSource || !item?.allergenReviewedBy || !item?.allergenReviewedAt)) return 'Confirmed allergen declarations need an evidence source, approver and approval date.'
    return true
  }),
  orderings: [{title: 'Menu order', name: 'menuOrder', by: [{field: 'category.orderRank', direction: 'asc'}, {field: 'displayOrder', direction: 'asc'}]}],
  preview: {
    select: {title: 'name', category: 'category.title', price: 'pricePence', hidden: 'hidePrice', available: 'available', media: 'image'},
    prepare: ({title, category, price, hidden, available, media}) => ({
      title,
      subtitle: `${category || 'Uncategorised'} · ${hidden || price == null ? 'Price hidden' : `£${(price / 100).toFixed(2)}`} · ${available ? 'Available' : 'Unavailable'}`,
      media,
    }),
  },
})
