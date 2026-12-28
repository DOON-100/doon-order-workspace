import {FollowupBackupService} from './followup-backup.js';
import {UpdateService} from './update.js';
import {BusinessFollowupWriteService} from './business-followup-write.js';
import {ProjectCollaborationWriteService} from './project-collaboration-write.js';
import {AdminWriteService} from './admin-write.js';
import {CommunicationWriteService} from './communication-write.js';
import {WorkspaceToolsService} from './workspace-tools-write.js';
import {ComplaintWriteService} from './complaint-write.js';
import {ProjectFinanceWriteService} from './project-finance-write.js';
import {ArWriteService} from './ar-write.js';
import {CollectionWriteService} from './collection-write.js';
import {PurchaseWriteService} from './purchase-write.js';
import {DeliveryWriteService,type ServiceRecordKind} from './delivery-write.js';
import {ProcessRecordService} from './process-write.js';
import {ProductionWriteService} from './production-write.js';
import {PlanningWriteService} from './planning-write.js';
import {SupplierWriteService} from './supplier-write.js';
import {EngineeringWriteService} from './engineering-write.js';
import {ProjectEngineeringService} from './project-engineering.js';
import {EngineeringRecordService} from './engineering-records.js';
import {BusinessDocumentWriteService} from './documents-write.js';
import {OrderWriteService} from './order-write.js';
import {KingdeeSalesService} from './kingdee-sales.js';
import {ApiClient, cliInvocation, cookieSession} from './client.js';
import {StateStore, sessionStatus} from './state.js';
import {CliError} from './errors.js';
import {ProjectChildWriteService,ProjectTaskWriteService,ProjectRecycleService,ProjectDevelopmentService,CustomerAttachmentService,CustomerTransferService,CustomerTaskService} from './project-child-write.js';
import {SalesWriteService} from './sales-write.js';
import {ProjectEntryService} from './project-entries.js';
import {FollowupActionService} from './followup-actions.js';
import {QuoteWriteService} from './quote-write.js';
import {QuoteResourceService} from './quote-resources.js';
import {QuoteDeskService} from './quote-desk.js';
import {QuoteLegacyImportService} from './quote-legacy-import.js';
import {QuoteHandoffService} from './quote-handoffs.js';
import {QuoteFileService} from './quote-files.js';
import {PriceArchiveService} from './price-archive.js';
import {SalesService} from './sales.js';
import {SalesEntryService} from './sales-entry.js';
import {commands,foundationCommands} from './catalog.js';
import {OrderService} from './orders.js';
import {EngineeringService} from './engineering.js';
import {PlanningService} from './planning.js';
import {OperationsService} from './operations.js';
import {FinanceService} from './finance.js';

function userFrom(data: any) {
  const u = data?.user;
  if (u === null) return null;
  if (!u || typeof u.username !== 'string' || typeof u.role !== 'string' || typeof u.mustChange !== 'boolean' ||
    !u.identity || typeof u.identity.id !== 'string' || typeof u.identity.name !== 'string' || typeof u.identity.email !== 'string') throw new CliError('INVALID_RESPONSE', '员工身份响应不符合当前接口协议。', 5);
  if (u.role === 'supplier') throw new CliError('EMPLOYEE_REQUIRED', '此 CLI 使用员工入口，请使用员工账号。', 4);
  return {username: u.username, role: u.role, mustChange: u.mustChange, personnelType: typeof u.personnelType === 'string' ? u.personnelType : null,
    identity: {id: u.identity.id, name: u.identity.name, email: u.identity.email}};
}

export class FoundationService {
 adminWrite(){return new AdminWriteService(this.store,this.transport);}
 communicationWrite(){return new CommunicationWriteService(this.store,this.transport);}
 workspaceTools(){return new WorkspaceToolsService(this.store,this.transport);}
 complaintWrite(){return new ComplaintWriteService(this.store,this.transport);}
 projectFinanceWrite(){return new ProjectFinanceWriteService(this.store,this.transport);}
 arWrite(){return new ArWriteService(this.store,this.transport);}
 collectionWrite(){return new CollectionWriteService(this.store,this.transport);}
  constructor(public store = new StateStore(), private transport: typeof fetch = fetch) {}
  update() { return new UpdateService(this.store, this.transport); }
  sales() { return new SalesService(this.store, this.transport); }
  salesEntry() { return new SalesEntryService(this.store, this.transport); }
  salesWrite() { return new SalesWriteService(this.store, this.transport); }
  projectEntries() { return new ProjectEntryService(this.store, this.transport); }
  followupActions() { return new FollowupActionService(this.store, this.transport); }
  quoteWrite() { return new QuoteWriteService(this.store, this.transport); }
  quoteResources() { return new QuoteResourceService(this.store, this.transport); }
  quoteDesk() { return new QuoteDeskService(this.store, this.transport); }
  quoteLegacyImport() { return new QuoteLegacyImportService(this.store, this.transport); }
  quoteHandoffs() { return new QuoteHandoffService(this.store, this.transport); }
  quoteFiles() { return new QuoteFileService(this.store, this.transport); }
  priceArchives() { return new PriceArchiveService(this.store, this.transport); }
  projectChildWrite() { return new ProjectChildWriteService(this.store, this.transport); }
  projectTaskWrite() { return new ProjectTaskWriteService(this.store, this.transport); }
  projectRecycle() { return new ProjectRecycleService(this.store, this.transport); }
  projectDevelopment() { return new ProjectDevelopmentService(this.store, this.transport); }
  customerAttachments() { return new CustomerAttachmentService(this.store, this.transport); }
  customerTransfers() { return new CustomerTransferService(this.store, this.transport); }
  customerTasks() { return new CustomerTaskService(this.store, this.transport); }
  documentsWrite() { return new BusinessDocumentWriteService(this.store, this.transport); }
  orderWrite() { return new OrderWriteService(this.store, this.transport); }
  kingdeeSales() { return new KingdeeSalesService(this.store, this.transport); }
  orders() { return new OrderService(this.store, this.transport); }
  engineeringWrite() { return new EngineeringWriteService(this.store,this.transport); }
  projectEngineering() { return new ProjectEngineeringService(this.store,this.transport); }
  engineeringRecords() { return new EngineeringRecordService(this.store,this.transport); }
  engineering() { return new EngineeringService(this.store, this.transport); }
  planning() { return new PlanningService(this.store, this.transport); }
  processRecords() { return new ProcessRecordService(this.store,this.transport); }
  productionWrite() { return new ProductionWriteService(this.store,this.transport); }
  serviceRecordWrite(kind:string) { if(!['customer_profile','followup','project','sample'].includes(kind))throw new CliError('UNSUPPORTED_OPERATION','未接入该客服记录类型。',2);return new DeliveryWriteService(this.store,this.transport,kind as ServiceRecordKind); }
  followupBackup() {return new FollowupBackupService(this.store,this.transport);}
  businessFollowupWrite() {return new BusinessFollowupWriteService(this.store,this.transport);}
  projectCollaborationWrite() {return new ProjectCollaborationWriteService(this.store,this.transport);}
  deliveryWrite() { return new DeliveryWriteService(this.store,this.transport); }
  purchaseWrite() { return new PurchaseWriteService(this.store,this.transport); }
  planningWrite() { return new PlanningWriteService(this.store,this.transport); }
  supplierWrite() { return new SupplierWriteService(this.store,this.transport); }
  operations() { return new OperationsService(this.store, this.transport); }
  finance() { return new FinanceService(this.store, this.transport); }

  async whoami() {
    const config = await this.store.config(), saved = await this.store.session(config);
    if (!saved) throw new CliError('AUTH_REQUIRED', '请先运行 doon login 登录员工账号。', 4);
    try {
      const user = userFrom((await new ApiClient(config, this.transport).request('/api/auth/session', saved)).data);
      if (!user) throw new CliError('AUTH_REQUIRED', '登录已过期或被撤销，请重新登录。', 4);
      cliInvocation.getStore()?.actor(user.username);
      if (!saved.username) await this.store.rememberActor(saved, user.username);
      return user;
    } catch (error) {
      if (error instanceof CliError && error.code === 'AUTH_REQUIRED') await this.store.clearSession();
      throw error;
    }
  }

  async login(credentials: (origin: string) => Promise<{username: string; password: string}>) {
    const config = await this.store.config();
    const existing = await this.store.session(config);
    if (existing) {
      try { return {user: await this.whoami(), reused: true, ...sessionStatus(existing, config)}; }
      catch (error) { if (!(error instanceof CliError) || error.code !== 'AUTH_REQUIRED') throw error; }
    }
    cliInvocation.getStore()?.clearActor();
    await this.store.checkCredentialStore();
    const api = new ApiClient(config, this.transport);
    const input = await credentials(config.origin);
    try {
      if (!/^[a-z][a-z0-9._-]{2,31}$/.test(input.username) || !input.password || input.password.length > 128) throw new CliError('INVALID_CREDENTIAL_INPUT', '请核对员工账号及密码格式。', 2);
      const capability = (await api.request('/api/auth/session')).data;
      userFrom(capability);
      let kind: 'cli' | 'web' = capability.cliSessionSupported === true ? 'cli' : 'web';
      let response;
      try { response = await api.request(kind === 'cli' ? '/api/auth/cli-login' : '/api/auth/login', null, input); }
      catch (error) {
        if (kind !== 'cli' || !(error instanceof CliError) || error.code !== 'NOT_FOUND') throw error;
        kind = 'web';
        response = await api.request('/api/auth/login', null, input);
      }
      const user = userFrom(response.data);
      if (!user) throw new CliError('INVALID_RESPONSE', '登录后未返回员工身份。', 5);
      cliInvocation.getStore()?.actor(user.username);
      const saved = {...cookieSession(response.headers, config, kind), username: user.username};
      try { await this.store.saveSession(saved); }
      catch {
        try { await new ApiClient(config, this.transport).request('/api/auth/logout', saved, {}); } catch {}
        throw new CliError('CREDENTIAL_STORE_FAILED', '登录后未能保存加密会话，请检查本机配置目录后重试。', 3);
      }
      return {user, reused: false, ...sessionStatus(saved, config)};
    } finally { input.password = ''; }
  }

  async logout(localOnly = false) {
    if (localOnly) { await this.store.clearSession(); return {localCleared: true, serverRevoked: false}; }
    const config = await this.store.config(), saved = await this.store.session(config);
    if (!saved) { await this.store.clearSession(); return {localCleared: true, serverRevoked: false, alreadySignedOut: true}; }
    try { await new ApiClient(config, this.transport).request('/api/auth/logout', saved, {}); }
    catch (error) {
      if (!(error instanceof CliError) || error.code !== 'AUTH_REQUIRED') throw error;
    }
    await this.store.clearSession();
    return {localCleared: true, serverRevoked: true};
  }

  async doctor() {
    const config = await this.store.config(), api = new ApiClient(config, this.transport);
    const health = (await api.request('/health')).data;
    if (health?.ok !== true || typeof health.service !== 'string') throw new CliError('INVALID_RESPONSE', '服务存活检查未返回中台协议。', 5);
    const mode = (await api.request('/api/review-mode')).data;
    if (typeof mode?.readOnly !== 'boolean') throw new CliError('INVALID_RESPONSE', '无法核对服务器运行模式。', 5);
    let user = null;
    try { user = await this.whoami(); }
    catch (error) { if (!(error instanceof CliError) || error.code !== 'AUTH_REQUIRED') throw error; }
    return {origin: config.origin, reachable: true, localTest: config.localHttp, readOnly: mode.readOnly,
      syntheticOnly: mode.syntheticOnly === true, authenticated: !!user, mustChange: user?.mustChange ?? false,
      credentialStorage: process.platform === 'win32' ? 'windows-dpapi-current-user' : 'unsupported',
      ...sessionStatus(user ? await this.store.session(config) : null, config),
      serverBuild: null, compatibility: 'foundation-endpoints-probed',
      installedBusinessCommands: commands.length - foundationCommands.length, businessCommandsAvailable: null};
  }
}
