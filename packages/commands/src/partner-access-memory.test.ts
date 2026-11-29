import { describePartnerAccessContract } from './partner-access.contract';
import { createMemoryPartnerAccess } from './testing';

describePartnerAccessContract('memory', async () => createMemoryPartnerAccess());
