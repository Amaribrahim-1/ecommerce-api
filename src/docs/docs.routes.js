import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { openApiDocument } from './openapi.js';

// Mounted at /api/v1/docs. Public: it describes the API and holds no data.
export const docsRouter = Router();

docsRouter.get('/openapi.json', (req, res) => {
  res.json(openApiDocument);
});

docsRouter.use(
  '/',
  swaggerUi.serve,
  swaggerUi.setup(openApiDocument, {
    customSiteTitle: 'E-commerce API docs',
    swaggerOptions: {
      // The online validator badge would be blocked by the CSP of helmet.
      validatorUrl: null,
      // Keeps the token after a reload of the page.
      persistAuthorization: true,
    },
  }),
);
