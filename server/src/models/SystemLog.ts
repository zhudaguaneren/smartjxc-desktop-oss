import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import User from './User';

export interface SystemLogAttributes {
  id: number;
  userId?: number | null;
  username?: string;
  module: string;
  action: string;
  targetId?: string; // ID of the object being acted upon (optional)
  details?: string;
  ip?: string;
  status: 'success' | 'failure';
  createdAt?: Date;
  updatedAt?: Date;
}

type SystemLogCreationAttributes = Optional<SystemLogAttributes, 'id'>;

class SystemLog
  extends Model<SystemLogAttributes, SystemLogCreationAttributes>
  implements SystemLogAttributes
{
  public id!: number;
  public userId?: number | null;
  public username?: string;
  public module!: string;
  public action!: string;
  public targetId?: string;
  public details?: string;
  public ip?: string;
  public status!: 'success' | 'failure';
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

SystemLog.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      field: 'user_id',
    },
    username: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    module: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    action: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    targetId: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'target_id',
    },
    details: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    ip: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'success',
    },
  },
  {
    sequelize,
    tableName: 'system_logs',
  },
);

// Association
SystemLog.belongsTo(User, { foreignKey: 'userId', as: 'user' });

export default SystemLog;
