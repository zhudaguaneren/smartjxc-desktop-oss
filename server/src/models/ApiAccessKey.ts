import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

export interface ApiAccessKeyAttributes {
  id: number;
  name: string;
  userId: number;
  jti: string;
  tokenHash: string;
  authEpoch: string;
  scopes: string[];
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt?: Date;
}

type ApiAccessKeyCreationAttributes = Optional<
  ApiAccessKeyAttributes,
  'id' | 'revokedAt' | 'lastUsedAt'
>;

class ApiAccessKey
  extends Model<ApiAccessKeyAttributes, ApiAccessKeyCreationAttributes>
  implements ApiAccessKeyAttributes
{
  public id!: number;
  public name!: string;
  public userId!: number;
  public jti!: string;
  public tokenHash!: string;
  public authEpoch!: string;
  public scopes!: string[];
  public expiresAt!: Date;
  public revokedAt!: Date | null;
  public lastUsedAt!: Date | null;
  public readonly createdAt!: Date;
}

ApiAccessKey.init(
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(80), allowNull: false },
    userId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'user_id',
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    jti: { type: DataTypes.UUID, allowNull: false, unique: true },
    tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true, field: 'token_hash' },
    authEpoch: { type: DataTypes.UUID, allowNull: false, field: 'auth_epoch' },
    scopes: { type: DataTypes.JSON, allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
    revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
    lastUsedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_used_at' },
  },
  {
    sequelize,
    tableName: 'api_access_keys',
    updatedAt: false,
    indexes: [{ name: 'api_access_keys_user_created', fields: ['user_id', 'created_at'] }],
  },
);

export default ApiAccessKey;
