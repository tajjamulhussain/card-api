import router from '@adonisjs/core/services/router'
import path from 'node:path'

const BookingController = () => import('#controllers/checkout_controller')
const ShopifyWebhookController = () => import('#controllers/shopify_webhook_controller')

router
  .group(() => {
    router.post('/checkout', [BookingController, 'orderCheckout'])
    router.post('/webhooks/order-paid', [ShopifyWebhookController, 'orderPaid'])
    router.get('/orders/:orderId/csv', async ({ params, response }) => {
      const { orderId } = params
      const fileName = `order_${orderId}_card_collection.csv`
      const filePath = path.join(process.cwd(), 'order_csv_exports', fileName)
      try {
        return response.download(filePath)
      } catch {
        return response.notFound({ code: 404, message: 'CSV not found' })
      }
    })
  })
  .prefix('api/v1')
