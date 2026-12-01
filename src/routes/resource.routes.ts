import { Router } from 'express';
import { listResourcesController } from '../controllers/resource.controller';
import { rejectUnsafeInput } from '../middleware/sanitize';

// The catalog is public: it holds no personal data and is needed before a student signs in.
export const resourceRouter = Router();
resourceRouter.get('/resources', rejectUnsafeInput, listResourcesController);
