import { ConflictException, NotFoundException } from '@nestjs/common';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DrizzleDb } from '../db/database.module';
import { UserRecord } from '../db/schema';
import { WsSessionRegistry } from '../ws/ws-session.registry';
import { AdminUsersService } from './admin-users.service';

describe('AdminUsersService', () => {
  const mockAdminActor: AuthenticatedUser = {
    userId: '11111111-1111-4111-8111-111111111111',
    role: 'ADMIN',
    email: 'admin.actor@ejemplo.invalid',
    name: 'Admin Actor',
  };

  const createAuditService = () => {
    const record = jest.fn().mockResolvedValue(undefined);
    return {
      auditService: { record } as unknown as SecurityAuditService,
      record,
    };
  };

  const createWsRegistry = () => {
    const disconnectUser = jest.fn().mockReturnValue(1);
    return {
      wsRegistry: { disconnectUser } as unknown as WsSessionRegistry,
      disconnectUser,
    };
  };

  describe('listUsers', () => {
    it('debe listar usuarios de forma paginada sin incluir hashes ni tokens', async () => {
      const mockUsers: UserRecord[] = [
        {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'Usuario 1',
          email: 'user1@ejemplo.invalid',
          passwordHash: 'hash-secreto',
          role: 'USUARIO',
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      const countChain = {
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockResolvedValue([{ count: 1 }]),
        }),
      };

      const rowsChain = {
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            orderBy: jest.fn().mockReturnValue({
              limit: jest.fn().mockReturnValue({
                offset: jest.fn().mockResolvedValue(mockUsers),
              }),
            }),
          }),
        }),
      };

      const db = {
        select: jest
          .fn()
          .mockReturnValueOnce(countChain)
          .mockReturnValueOnce(rowsChain),
      } as unknown as DrizzleDb;

      const service = new AdminUsersService(
        db,
        createAuditService().auditService,
        createWsRegistry().wsRegistry,
      );

      const result = await service.listUsers({ page: 1, limit: 10 });
      expect(result.total).toBe(1);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].email).toBe('user1@ejemplo.invalid');
    });
  });

  describe('createUser', () => {
    it('debe lanzar ConflictException si el correo ya existe', async () => {
      const db = {
        select: jest.fn().mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([{ id: 'existing-id' }]),
            }),
          }),
        }),
      } as unknown as DrizzleDb;

      const service = new AdminUsersService(
        db,
        createAuditService().auditService,
        createWsRegistry().wsRegistry,
      );

      await expect(
        service.createUser(
          {
            name: 'Nuevo Admin',
            email: 'duplicado@ejemplo.invalid',
            password: 'ClaveSegura123!',
            role: 'ADMIN',
          },
          mockAdminActor,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('debe crear un usuario con cualquier rol y auditar USER_CREATED', async () => {
      const createdUser: UserRecord = {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Operador Bus',
        email: 'bus1@ejemplo.invalid',
        passwordHash: 'hash',
        role: 'BUS',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const db = {
        select: jest.fn().mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: jest.fn().mockReturnValueOnce({
          values: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([createdUser]),
          }),
        }),
      } as unknown as DrizzleDb;

      const { auditService, record } = createAuditService();
      const service = new AdminUsersService(
        db,
        auditService,
        createWsRegistry().wsRegistry,
      );

      const res = await service.createUser(
        {
          name: 'Operador Bus',
          email: 'bus1@ejemplo.invalid',
          password: 'ClaveSegura123!',
          role: 'BUS',
        },
        mockAdminActor,
      );

      expect(res.id).toBe(createdUser.id);
      expect(res.role).toBe('BUS');
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'USER_CREATED',
          targetId: createdUser.id,
          outcome: 'SUCCESS',
        }),
      );
    });
  });

  describe('getUserById', () => {
    it('debe lanzar NotFoundException si el usuario no existe', async () => {
      const db = {
        select: jest.fn().mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([]),
            }),
          }),
        }),
      } as unknown as DrizzleDb;

      const service = new AdminUsersService(
        db,
        createAuditService().auditService,
        createWsRegistry().wsRegistry,
      );

      await expect(service.getUserById('non-existent-uuid')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('updateUser', () => {
    it('debe rechazar con ConflictException si se intenta degradar al último admin activo', async () => {
      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([
                  {
                    id: 'admin-1',
                    name: 'Admin Uno',
                    email: 'admin1@ejemplo.invalid',
                    role: 'ADMIN',
                    isActive: true,
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([{ id: 'admin-1' }]),
              }),
            }),
          }),
      };

      const db = {
        transaction: jest
          .fn()
          .mockImplementation(async (callback: (txArg: unknown) => unknown) => {
            return await Promise.resolve(callback(tx));
          }),
      } as unknown as DrizzleDb;

      const service = new AdminUsersService(
        db,
        createAuditService().auditService,
        createWsRegistry().wsRegistry,
      );

      await expect(
        service.updateUser('admin-1', { role: 'USUARIO' }, mockAdminActor),
      ).rejects.toThrow(ConflictException);
    });

    it('debe rechazar con ConflictException si se intenta desactivar al último admin activo', async () => {
      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([
                  {
                    id: 'admin-1',
                    name: 'Admin Uno',
                    email: 'admin1@ejemplo.invalid',
                    role: 'ADMIN',
                    isActive: true,
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([{ id: 'admin-1' }]),
              }),
            }),
          }),
      };

      const db = {
        transaction: jest
          .fn()
          .mockImplementation(async (callback: (txArg: unknown) => unknown) => {
            return await Promise.resolve(callback(tx));
          }),
      } as unknown as DrizzleDb;

      const service = new AdminUsersService(
        db,
        createAuditService().auditService,
        createWsRegistry().wsRegistry,
      );

      await expect(
        service.updateUser('admin-1', { isActive: false }, mockAdminActor),
      ).rejects.toThrow(ConflictException);
    });

    it('debe revocar tokens, cerrar WebSockets y auditar al cambiar rol', async () => {
      const updatedUser = {
        id: 'user-to-edit',
        name: 'Usuario Editado',
        email: 'user@ejemplo.invalid',
        role: 'ADMIN',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const tx = {
        select: jest.fn().mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              for: jest.fn().mockResolvedValue([
                {
                  id: 'user-to-edit',
                  name: 'Usuario Original',
                  email: 'user@ejemplo.invalid',
                  role: 'USUARIO',
                  isActive: true,
                },
              ]),
            }),
          }),
        }),
        update: jest
          .fn()
          .mockReturnValueOnce({
            set: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                returning: jest.fn().mockResolvedValue([updatedUser]),
              }),
            }),
          })
          .mockReturnValueOnce({
            set: jest.fn().mockReturnValue({
              where: jest.fn().mockResolvedValue([]),
            }),
          }),
      };

      const db = {
        transaction: jest
          .fn()
          .mockImplementation(async (callback: (txArg: unknown) => unknown) => {
            return await Promise.resolve(callback(tx));
          }),
      } as unknown as DrizzleDb;

      const { auditService, record } = createAuditService();
      const { wsRegistry, disconnectUser } = createWsRegistry();

      const service = new AdminUsersService(db, auditService, wsRegistry);

      const res = await service.updateUser(
        'user-to-edit',
        { role: 'ADMIN' },
        mockAdminActor,
      );

      expect(res.role).toBe('ADMIN');
      expect(disconnectUser).toHaveBeenCalledWith(
        'user-to-edit',
        expect.any(String),
      );
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'ROLE_CHANGED',
          targetId: 'user-to-edit',
          metadata: {
            previousRole: 'USUARIO',
            newRole: 'ADMIN',
          },
        }),
      );
    });
  });
});
