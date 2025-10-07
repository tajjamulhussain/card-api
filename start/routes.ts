import swagger from '#config/swagger'
import AutoSwagger from 'adonis-autoswagger'
import router from '@adonisjs/core/services/router'

router.get('/', async () => {
  return { status: 200, message: 'Welcome to card booking api' }
})

router.get('/api/v1/docs', async () => {
  return AutoSwagger.default.ui('/swagger', swagger)
})

router.get('/swagger', async () => {
  return AutoSwagger.default.docs(router.toJSON(), swagger)
})

import '#start/store/booking.routes'
