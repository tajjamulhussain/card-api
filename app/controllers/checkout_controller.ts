/* eslint-disable @typescript-eslint/naming-convention */
import { HttpContext } from '@adonisjs/core/http'
import axios from 'axios'

export default class BookingController {
  /**
   * @orderCheckout
   * @description Create a new order record
   * @requestBody <createBookingValidator>
   * @response 200 {Object} Order created successfully.
   * @response 402 {Object} Missing required fields.
   * @response 500 {Object} An error occurred while processing the order.
   **/
  async orderCheckout({ request, response }: HttpContext): Promise<void> {
    try {
      const body = request.body()
      const { name, card_number, language, set_name, year, manufacturer, number, line_items } = body

      // ✅ Validate line_items and variant
      const firstItem = line_items?.[0]
      const variantId = firstItem?.variant_id || null
      const quantity = firstItem?.quantity || 1 // 👈 Use quantity from frontend (default to 1)

      if (!variantId) {
        return response.badRequest({
          code: 400,
          message: 'Product variant not found. Cannot proceed.',
        })
      }

      // ✅ Split comma-separated values into arrays
      const names = name ? name.split(',').map((v: string) => v.trim()) : ['']
      const cardNumbers = card_number ? card_number.split(',').map((v: string) => v.trim()) : ['']
      const languages = language ? language.split(',').map((v: string) => v.trim()) : ['']
      const setNames = set_name ? set_name.split(',').map((v: string) => v.trim()) : ['']
      const years = year ? year.split(',').map((v: string) => v.trim()) : ['']
      const manufacturers = manufacturer
        ? manufacturer.split(',').map((v: string) => v.trim())
        : ['']
      const numbers = number ? number.split(',').map((v: string) => v.trim()) : ['']

      // ✅ Find the maximum length to create rows for each card
      const maxLength = Math.max(
        names.length,
        cardNumbers.length,
        languages.length,
        setNames.length,
        years.length,
        manufacturers.length,
        numbers.length
      )

      // ✅ Create line items for each card row
      const cartLines = []
      const storefrontVariantId = `gid://shopify/ProductVariant/${variantId}`

      for (let i = 0; i < maxLength; i++) {
        cartLines.push({
          quantity: quantity,
          merchandiseId: storefrontVariantId,
          attributes: [
            { key: 'name', value: names[i] || names[names.length - 1] || '' },
            {
              key: 'card_number',
              value: cardNumbers[i] || cardNumbers[cardNumbers.length - 1] || '',
            },
            { key: 'language', value: languages[i] || languages[languages.length - 1] || '' },
            { key: 'set_name', value: setNames[i] || setNames[setNames.length - 1] || '' },
            { key: 'year', value: years[i] || years[years.length - 1] || '' },
            {
              key: 'manufacturer',
              value: manufacturers[i] || manufacturers[manufacturers.length - 1] || '',
            },
            { key: 'number', value: numbers[i] || numbers[numbers.length - 1] || '' },
          ],
        })
      }

      // ✅ Prepare cart-level attributes with ALL card data (comma-separated for webhook)
      const cartAttributes = [
        { key: 'name', value: name || '' },
        { key: 'card_number', value: card_number || '' },
        { key: 'language', value: language || '' },
        { key: 'set_name', value: set_name || '' },
        { key: 'year', value: year || '' },
        { key: 'manufacturer', value: manufacturer || '' },
        { key: 'number', value: number || '' },
      ]

      // ✅ Prepare Shopify cart mutation
      const graphqlQuery = {
        query: `
        mutation cartCreate($input: CartInput!) {
          cartCreate(input: $input) {
            cart {
              id
              checkoutUrl
            }
            userErrors {
              field
              message
            }
          }
        }
      `,
        variables: {
          input: {
            lines: cartLines,
            attributes: cartAttributes,
          },
        },
      }

      const storefrontToken = process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN
      const storeDomain = process.env.SHOPIFY_API_URL

      const shopifyResponse = await axios.post(
        `${storeDomain}/api/2025-07/graphql.json`,
        graphqlQuery,
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Storefront-Access-Token': storefrontToken,
          },
        }
      )

      const cartData = shopifyResponse?.data?.data?.cartCreate
      if (!cartData?.cart?.checkoutUrl) {
        return response.internalServerError({
          code: 500,
          message: 'Failed to create Shopify cart',
          error: cartData?.userErrors || 'Unknown error',
        })
      }

      return response.ok({
        code: 200,
        message: 'Checkout created successfully',
        checkoutUrl: cartData.cart.checkoutUrl,
      })
    } catch (error) {
      console.error('Checkout error =>', error.response?.data || error)
      return response.internalServerError({
        code: 500,
        message: 'An error occurred while creating checkout',
        error: error.response?.data || error.message || error,
      })
    }
  }
}
