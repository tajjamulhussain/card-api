import router from '@adonisjs/core/services/router'

const BookingController = () => import('#controllers/checkout_controller')

router
  .group(() => {
    router.post('/checkout', [BookingController, 'orderCheckout'])
  })
  .prefix('api/v1')
